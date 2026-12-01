import { enTransaccion } from '../db.js';
import { HttpError } from '../errores.js';
import { clienteDeSesion } from '../middleware/auth.js';
import * as cotizacionesModel from '../models/cotizaciones.model.js';
import * as configuracionModel from '../models/configuracion.model.js';
import * as creditosModel from '../models/creditos.model.js';
import * as correos from '../models/correosCliente.model.js';
import * as notificaciones from '../models/notificaciones.model.js';
import { POOL } from '../models/listado.model.js';
import * as solicitudesModel from '../models/solicitudesCredito.model.js';
import * as ventasModel from '../models/ventas.model.js';
import { pesos, validarTransicion } from '../reglas.js';
import { enviarDato, enviarLista, enviarSinContenido } from '../views/respuesta.view.js';
import { exigirSinCreditoAbierto } from './creditos.controller.js';
import { exigirActivo } from './estados.js';
import { sincronizarVenta } from './documentosAutomaticos.js';

/**
 * Controlador de solicitudes de crédito.
 *
 * Una cotización-pedido a crédito crea su solicitud (Pendiente). El asesor
 * revisa el detalle y la consignación de la cuota inicial y la aprueba o no:
 *
 *   Aprobada  → se abre el crédito en la cartera del cliente por el total.
 *               Si la cotización lleva cuota inicial, la solicitud queda
 *               "Pendiente de cuota inicial" y el crédito sin empezar (no
 *               recibe abonos y su plazo no corre). Cuando se confirma el
 *               pago de la cuota, queda como su primer abono, el crédito
 *               empieza, la solicitud pasa sola a "Aprobada" y la cotización
 *               también.
 *
 * El estado no se cambia a mano: lo mueven estas acciones.
 *   Rechazada → la cotización se rechaza.
 *
 * También existen solicitudes sueltas (monto y plazo, sin cotización) que
 * crea un asesor: al aprobarlas se abre el crédito por ese monto.
 */

/** GET /solicitudes-credito — el portal solo ve las suyas. */
export async function listar(req, res) {
  const { pagina, porPagina } = req.validado.query;
  const resultado = await solicitudesModel.listar({ ...req.validado.query, clienteId: clienteDeSesion(req) });
  enviarLista(res, { ...resultado, pagina, porPagina });
}

/** POST /solicitudes-credito */
export async function crear(req, res) {
  const datos = req.validado.body;
  const clienteId = clienteDeSesion(req) ?? datos.clienteId;
  if (!clienteId) throw new HttpError(422, 'Selecciona el cliente.');

  await exigirActivo('cliente', clienteId);
  // Sin tope de monto: solo se exige no tener otro crédito abierto
  await exigirSinCreditoAbierto(POOL, clienteId);

  const numero = await solicitudesModel.crear({ clienteId, monto: datos.monto, plazoDias: datos.plazoDias });
  await correos.encolar(POOL, {
    clienteId,
    tipo: 'credito-solicitado',
    referencia: numero,
    datos: { monto: datos.monto, plazoDias: datos.plazoDias },
    clave: `credito-solicitado:${numero}`,
  });
  enviarDato(res, await solicitudesModel.buscarPorNumero(numero), 201);
}

/** GET /solicitudes-credito/:numero — con el detalle de su cotización y la consignación. */
export async function obtener(req, res) {
  const solicitud = await solicitudesModel.buscarPorNumero(req.params.numero, clienteDeSesion(req));
  if (!solicitud) throw new HttpError(404, 'La solicitud no existe.');
  let detalle = [];
  if (solicitud.cotizacion) {
    const cotizacion = await cotizacionesModel.buscarPorNumero(solicitud.cotizacion);
    detalle = await cotizacionesModel.lineas(cotizacion.id);
    solicitud.metodoPago = cotizacion.metodoPago;
    solicitud.interes = cotizacion.interes;
    solicitud.interesPorcentaje = cotizacion.interesPorcentaje;
    solicitud.subtotal = cotizacion.subtotal;
  }
  enviarDato(res, { ...solicitud, detalle });
}

/**
 * Aprobar la solicitud de una cotización: se abre el crédito por el total. La
 * cuota inicial se paga ahora (desde el portal o en el local); cuando el
 * asesor la confirma queda como abono y la cotización pasa a "Aprobada".
 */
async function aprobarDeCotizacion(db, solicitud) {
  const cotizacion = await cotizacionesModel.fila(db, solicitud.cotizacion_id);
  if (cotizacion.estado !== 'Pendiente') {
    throw new HttpError(422, `La cotización ${cotizacion.numero} está "${cotizacion.estado}": ya no se puede aprobar.`);
  }
  await creditosModel.crear(db, {
    clienteId: cotizacion.cliente_id,
    cotizacionId: cotizacion.id,
    montoTotal: cotizacion.total,
    plazoDias: cotizacion.plazo_dias,
    // El porcentaje con el que se calculó el interés de la cotización
    interesPorcentaje: cotizacion.interes_porcentaje,
    // Con cuota inicial, el crédito empieza cuando se pague
    iniciado: !(cotizacion.cuota_inicial > 0),
  });
  await cotizacionesModel.marcarCambio(db, cotizacion.id);
  return cotizacion;
}

/** No aprobar la solicitud de una cotización: la cotización se rechaza. */
async function rechazarDeCotizacion(db, solicitud, motivo) {
  const cotizacion = await cotizacionesModel.fila(db, solicitud.cotizacion_id);
  if (['Pendiente', 'En proceso'].includes(cotizacion.estado)) {
    await cotizacionesModel.actualizar(db, cotizacion.id, [
      ['estado', 'Rechazada'],
      ['motivo_cancelacion', `Crédito no aprobado: ${motivo}`],
    ]);
    await sincronizarVenta(db, cotizacion.id);
  }
}

/** PATCH /solicitudes-credito/:numero — aprobar o rechazar. */
export async function revisar(req, res) {
  const { estado, motivo } = req.validado.body;

  await enTransaccion(async (db) => {
    const solicitud = await solicitudesModel.bloquear(db, req.params.numero);
    if (!solicitud) throw new HttpError(404, 'La solicitud no existe.');
    validarTransicion('solicitudCredito', solicitud.estado, estado);

    if (estado === 'Rechazada' && !motivo) throw new HttpError(422, 'Indica el motivo del rechazo.');

    // Al aprobarla se abre el crédito en la cartera
    let cotizacion = null;
    if (estado === 'Aprobada') {
      await exigirSinCreditoAbierto(db, solicitud.cliente_id);
      if (solicitud.cotizacion_id) {
        cotizacion = await aprobarDeCotizacion(db, solicitud);
      } else {
        // Crédito suelto: al monto pedido se le suma el interés configurado hoy
        const porcentaje = await configuracionModel.interesCredito(db);
        const creditoNumero = await creditosModel.crear(db, {
          clienteId: solicitud.cliente_id,
          montoTotal: solicitud.monto + Math.round((solicitud.monto * porcentaje) / 100),
          plazoDias: solicitud.plazo_dias,
          interesPorcentaje: porcentaje,
        });
        // Sin cotización no nacería venta: sus abonos también deben contar como ventas
        await ventasModel.crearDeCredito(db, { creditoNumero, clienteId: solicitud.cliente_id });
      }
    }
    if (estado === 'Rechazada' && solicitud.cotizacion_id) await rechazarDeCotizacion(db, solicitud, motivo);
    // Aprobada con cuota inicial: queda esperando ese pago
    const estadoFinal = cotizacion?.cuota_inicial > 0 ? 'Pendiente de cuota inicial' : estado;
    await solicitudesModel.resolver(db, solicitud.id, { estado: estadoFinal, motivo: estado === 'Rechazada' ? motivo : null });
    await notificaciones.crear(
      estado === 'Aprobada'
        ? {
            clienteId: solicitud.cliente_id,
            titulo: `Crédito aprobado · ${solicitud.numero}`,
            // De una cotización: falta pagar la cuota inicial para que siga el pedido
            mensaje: cotizacion
              ? `Paga la cuota inicial de ${pesos(cotizacion.cuota_inicial)} desde "Mis cotizaciones" para continuar con la cotización ${cotizacion.numero}.`
              : 'Tu crédito ya aparece en "Mi cartera". Desde allí puedes registrar tus abonos.',
            enlace: cotizacion ? '/portal/pedidos' : '/portal/cartera',
            tipo: 'exito',
          }
        : {
            clienteId: solicitud.cliente_id,
            titulo: `Crédito no aprobado · ${solicitud.numero}`,
            mensaje: `Motivo: ${motivo}.`,
            enlace: '/portal/cartera',
            tipo: 'alerta',
          },
      db,
    );
    const deCotizacion = solicitud.cotizacion_id ? await cotizacionesModel.fila(db, solicitud.cotizacion_id) : null;
    await correos.encolar(db, {
      clienteId: solicitud.cliente_id,
      tipo: estado === 'Aprobada' ? 'credito-aprobado' : 'credito-rechazado',
      referencia: solicitud.numero,
      datos: {
        monto: solicitud.monto,
        plazoDias: solicitud.plazo_dias,
        cotizacion: deCotizacion?.numero ?? null,
        cuotaInicial: estado === 'Aprobada' && deCotizacion?.cuota_inicial > 0 ? deCotizacion.cuota_inicial : null,
        motivo: estado === 'Rechazada' ? motivo : null,
      },
      clave: `credito-revisado:${solicitud.numero}`,
    });
  });

  enviarDato(res, await solicitudesModel.buscarPorNumero(req.params.numero));
}

/** DELETE /solicitudes-credito/:numero — solo si sigue pendiente. */
export async function eliminar(req, res) {
  if (!(await solicitudesModel.eliminarPendiente(req.params.numero))) {
    throw new HttpError(422, 'Solo se elimina una solicitud pendiente.');
  }
  enviarSinContenido(res);
}
