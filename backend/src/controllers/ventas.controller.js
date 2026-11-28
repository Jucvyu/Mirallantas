import { enTransaccion } from '../db.js';
import { HttpError } from '../errores.js';
import { clienteDeSesion } from '../middleware/auth.js';
import * as abonosModel from '../models/abonos.model.js';
import * as clientesModel from '../models/clientes.model.js';
import * as configuracionModel from '../models/configuracion.model.js';
import * as creditosModel from '../models/creditos.model.js';
import * as empresaModel from '../models/empresa.model.js';
import * as notificaciones from '../models/notificaciones.model.js';
import * as ventasModel from '../models/ventas.model.js';
import { CUOTA_INICIAL_PORCENTAJE, cuotaMinimaDe, pesos } from '../reglas.js';
import { procesarEnvios } from '../utils/envioComprobantes.js';
import { enviarDocumento, enviarDocumentos } from '../views/documentos.view.js';
import { enviarPdfVenta } from '../views/pdf.view.js';
import { exigirActivo } from './estados.js';

/**
 * Controlador de ventas.
 *
 * Las ventas con detalle nacen solas al completar una cotización (ver
 * cotizaciones.controller.js). Aquí se registran las ventas directas y se
 * anulan. Una venta registrada no se edita ni se borra: si tiene un error,
 * se anula (queda en el historial con su motivo, la fecha y quién la anuló).
 *
 * Cuando una venta queda "Completada", la base deja en cola el envío de su
 * comprobante por correo (migración 0053); lo manda utils/envioComprobantes.js
 * después de guardar, así un fallo del correo nunca deshace la venta.
 */

/** Venta completa (cabecera + líneas), respetando el alcance del portal. */
async function leerCompleta(req, numero) {
  const venta = await ventasModel.buscarPorNumero(numero, { clienteId: clienteDeSesion(req) });
  return { ...venta, detalle: await ventasModel.lineas(venta.id) };
}

/** GET /ventas — el portal solo ve las suyas. */
export async function listar(req, res) {
  const { pagina, porPagina } = req.validado.query;
  const clienteId = clienteDeSesion(req);
  const resultado = await ventasModel.listar({ ...req.validado.query, clienteId });
  enviarDocumentos(res, { ...resultado, pagina, porPagina }, Boolean(clienteId));
}

/** GET /ventas/:numero */
export async function obtener(req, res) {
  enviarDocumento(res, await leerCompleta(req, req.params.numero), Boolean(clienteDeSesion(req)));
}

/**
 * GET /ventas/:numero/pdf (personal) y GET /portal/ventas/:numero/pdf
 * (cliente, solo las suyas) — comprobante de la venta en PDF.
 */
export async function pdf(req, res) {
  const venta = await ventasModel.buscarPorNumero(req.params.numero, { clienteId: clienteDeSesion(req) });
  const [lineas, cliente, empresa] = await Promise.all([
    ventasModel.lineas(venta.id),
    clientesModel.paraDocumento(venta.clienteId),
    empresaModel.obtener(),
  ]);
  await enviarPdfVenta(res, { empresa, venta, cliente, lineas });
}

/**
 * POST /ventas — venta directa (ya hecha: nace "Completada").
 *
 * A crédito, `total` es el valor de los productos: se le suma el interés con
 * el porcentaje que tenga configurado el Administrador (queda guardado en la
 * venta) y la cuota inicial cubre al menos el 30 % del total con interés.
 */
export async function crear(req, res) {
  const v = req.validado.body;
  const esCredito = v.metodoPago === 'Crédito';
  const porcentaje = esCredito ? await configuracionModel.interesCredito() : null;
  const interes = esCredito ? Math.round((v.total * porcentaje) / 100) : 0;
  const total = v.total + interes;
  const cuotaInicial = esCredito ? (v.cuotaInicial ?? 0) : 0;

  if (esCredito) {
    const minimo = cuotaMinimaDe(total, v.metodoPago);
    if (cuotaInicial < minimo) {
      throw new HttpError(
        422,
        `La cuota inicial debe ser de al menos ${pesos(minimo)} (${CUOTA_INICIAL_PORCENTAJE} % del total con interés).`,
      );
    }
    if (cuotaInicial >= total) throw new HttpError(422, 'Si se paga todo de una vez, registra la venta de contado.');
  }
  await exigirActivo('cliente', v.clienteId);
  await exigirActivo('proveedor', v.proveedorId);

  const numero = await ventasModel.crearDirecta({ ...v, total, cuotaInicial, interes, interesPorcentaje: porcentaje });
  // El comprobante sale por correo ya, sin esperar a la siguiente revisión
  procesarEnvios();
  enviarDocumento(res, await leerCompleta(req, numero), false, 201);
}

/**
 * PATCH /ventas/:numero — retirado. Las ventas ya no se editan: las
 * correcciones se hacen anulando la venta (POST /ventas/:numero/anular).
 */
export function edicionRetirada() {
  throw new HttpError(405, 'Las ventas registradas no se editan. Si tiene un error, anúlala con su motivo.');
}

/**
 * POST /ventas/:numero/anular — anulación controlada y trazable.
 *
 * En una transacción, con la venta bloqueada:
 *   · la venta pasa a "Anulada" con el motivo, la fecha y el usuario;
 *   · si era a crédito, su crédito queda anulado (deja de ser deuda abierta y
 *     de recibir abonos) y los abonos que estaban por revisar se rechazan;
 *   · los abonos ya confirmados y las líneas se conservan como historial;
 *   · el cliente recibe el aviso en su portal.
 * Los reportes (dashboard, resumen y Excel) ya no la cuentan. El aplicativo
 * no maneja stock, así que no hay existencias que devolver.
 */
export async function anular(req, res) {
  const { motivo } = req.validado.body;

  await enTransaccion(async (db) => {
    const venta = await ventasModel.buscarPorNumero(req.params.numero, { bloquear: 'v' }, db);
    if (venta.estado === 'Anulada') throw new HttpError(422, 'La venta ya está anulada.');

    await ventasModel.anular(db, venta.id, { usuarioId: req.usuario.id, motivo });

    let detalleCredito = '';
    const credito = await creditosModel.anularDeVenta(db, venta.id);
    if (credito) {
      const rechazados = await abonosModel.rechazarPendientesDeCredito(db, credito.numero, `Venta ${venta.numero} anulada.`);
      detalleCredito = ` El crédito ${credito.numero} quedó anulado${rechazados ? ` y ${rechazados} abono(s) por revisar se rechazaron` : ''}.`;
    }

    await notificaciones.crear(
      {
        clienteId: venta.clienteId,
        titulo: `Venta anulada · ${venta.numero}`,
        mensaje: `La venta ${venta.numero} fue anulada. Motivo: ${motivo}${detalleCredito}`,
        enlace: '/portal/pedidos',
        tipo: 'alerta',
      },
      db,
    );
  });

  enviarDocumento(res, await leerCompleta(req, req.params.numero));
}

/** GET /portal/ventas/:numero/pdf — solo el cliente dueño de la venta. */
export async function pdfDesdePortal(req, res) {
  if (!clienteDeSesion(req)) throw new HttpError(403, 'Esta acción es para los clientes del portal.');
  await pdf(req, res);
}
