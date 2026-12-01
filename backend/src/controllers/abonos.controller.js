import { enTransaccion } from '../db.js';
import { claveIdempotencia } from '../middleware/idempotencia.js';
import { HttpError } from '../errores.js';
import * as abonosModel from '../models/abonos.model.js';
import * as correos from '../models/correosCliente.model.js';
import * as creditosModel from '../models/creditos.model.js';
import * as ventasModel from '../models/ventas.model.js';
import * as notificaciones from '../models/notificaciones.model.js';
import { exigirMedioAceptado, pesos, validarTransicion, exigirAbonoMinimo } from '../reglas.js';
import { enviarDato, enviarLista } from '../views/respuesta.view.js';
import { enviarPdfAbono } from '../views/pdf.view.js';
import * as empresaModel from '../models/empresa.model.js';
import { reflejarAbonoEnVenta } from './documentosAutomaticos.js';

/**
 * Controlador de abonos (validación del asesor).
 *
 * Confirmar un abono significa que el dinero llegó: en ese momento, y en
 * la misma transacción, se descuenta del saldo del crédito. Rechazarlo
 * guarda el motivo y le pide al cliente que vuelva a subir el abono. En
 * los dos casos el cliente recibe una notificación.
 */

/**
 * GET /abonos/facturas — facturas (ventas a crédito) que admiten abonos,
 * para el buscador del formulario. ?clienteId= limita a un cliente.
 */
export async function facturas(req, res) {
  enviarDato(res, await abonosModel.facturasConSaldo(req.validado.query));
}

/**
 * POST /abonos — el asesor registra un pago sobre una factura.
 *
 * En una sola transacción, con la factura y su crédito bloqueados: valida
 * la factura, que el monto sea mayor que cero y que no supere el saldo,
 * guarda el abono como "Confirmado" (el dinero ya lo recibió el asesor) y
 * descuenta el saldo. Si algo falla no queda ni el abono ni el descuento.
 * La clave de idempotencia evita registrarlo dos veces por un doble envío.
 *
 * Se puede pagar con un medio o mixto (efectivo + transferencia): en el
 * mixto se guarda cuánto entró por cada uno. El comprobante de la
 * transferencia es opcional para el asesor; si lo adjunta queda guardado.
 */
export async function registrarEnFactura(req, res) {
  const datos = req.validado.body;
  const esMixto = datos.medioPago === 'Mixto';
  if (!esMixto) exigirMedioAceptado(datos.medioPago);
  // Hay transferencia (sola o en el mixto): solo entonces se guarda su soporte
  const conTransferencia = datos.medioPago === 'Transferencia' || (esMixto && datos.montoTransferencia > 0);
  const clave = claveIdempotencia(req);
  let repetido = false;

  const numero = await enTransaccion(async (db) => {
    const factura = await abonosModel.facturaBloqueada(db, datos.factura);
    if (!factura) throw new HttpError(422, 'La factura no existe o no es una venta a crédito.');
    const existente = clave && (await abonosModel.numeroPorClave(db, factura.credito_id, clave));
    if (existente) {
      repetido = true;
      return existente;
    }
    if (factura.estado === 'Anulada' || factura.anulado_en) throw new HttpError(422, 'La factura está anulada: no recibe abonos.');
    if (!factura.iniciado) throw new HttpError(422, 'El crédito empieza cuando se pague la cuota inicial.');
    if (!factura.activo) throw new HttpError(422, 'El crédito de la factura está inactivo: no recibe abonos por ahora.');
    if (factura.saldo_pendiente <= 0) throw new HttpError(422, 'La factura ya está pagada.');
    if (datos.monto > factura.saldo_pendiente) {
      throw new HttpError(422, `El abono no puede superar el saldo pendiente (${pesos(factura.saldo_pendiente)}).`);
    }
    exigirAbonoMinimo(datos.monto, factura.saldo_pendiente);
    const nuevo = await abonosModel.crear(db, {
      creditoId: factura.credito_id,
      monto: datos.monto,
      medioPago: datos.medioPago,
      comprobante: conTransferencia ? (datos.comprobante ?? null) : null,
      claveIdempotencia: clave,
      estado: 'Confirmado',
      montoEfectivo: esMixto ? datos.montoEfectivo : null,
      montoTransferencia: esMixto ? datos.montoTransferencia : null,
    });
    await creditosModel.descontarSaldo(db, factura.credito_id, datos.monto);
    // Lo registró el asesor y ya entra confirmado: el correo lo dice así
    await correos.encolar(db, {
      clienteId: factura.cliente_id,
      tipo: 'abono-confirmado',
      referencia: nuevo,
      datos: { monto: datos.monto, medioPago: datos.medioPago, credito: factura.numero, saldo: factura.saldo_pendiente - datos.monto },
      clave: `abono-revisado:${nuevo}`,
    });
    // La venta a crédito refleja lo confirmado: sube con este abono
    await ventasModel.recalcularTotalCredito(db, factura.venta_id);
    await notificaciones.crear(
      {
        clienteId: factura.cliente_id,
        titulo: `Abono registrado · ${factura.numero}`,
        mensaje: `Registramos tu pago de ${pesos(datos.monto)}. Saldo pendiente: ${pesos(factura.saldo_pendiente - datos.monto)}.`,
        enlace: '/portal/cartera',
        tipo: 'exito',
      },
      db,
    );
    return nuevo;
  });

  enviarDato(res, await abonosModel.buscarPorNumero(numero), repetido ? 200 : 201);
}

/** GET /abonos */
export async function listar(req, res) {
  const { pagina, porPagina } = req.validado.query;
  const resultado = await abonosModel.listar(req.validado.query);
  enviarLista(res, { ...resultado, pagina, porPagina });
}

/** PATCH /abonos/:numero — confirmar, rechazar o corregir uno pendiente. */
export async function actualizar(req, res) {
  const cambios = req.validado.body;
  exigirMedioAceptado(cambios.medioPago);

  await enTransaccion(async (db) => {
    const abono = await abonosModel.bloquearConCredito(db, req.params.numero);
    if (!abono) throw new HttpError(404, 'El abono no existe.');

    // ---- Corregir monto o medio de pago (solo si sigue pendiente)
    if ((cambios.monto !== undefined || cambios.medioPago) && abono.estado !== 'Pendiente') {
      throw new HttpError(422, 'Solo se corrige un abono pendiente.');
    }
    if (cambios.monto !== undefined) {
      await abonosModel.actualizar(db, abono.id, [['monto', cambios.monto]]);
      abono.monto = cambios.monto;
    }
    if (cambios.medioPago) {
      // Un abono mixto se corrige registrándolo de nuevo: su desglose no se adivina
      if (abono.monto_efectivo !== null) throw new HttpError(422, 'Un abono mixto no cambia de medio: recházalo y regístralo de nuevo.');
      await abonosModel.actualizar(db, abono.id, [['metodo_pago', cambios.medioPago]]);
    }

    // ---- Cambio de estado
    if (cambios.estado && cambios.estado !== abono.estado) {
      validarTransicion('abono', abono.estado, cambios.estado);
      // Confirmar = el dinero llegó: se descuenta del saldo del crédito
      if (cambios.estado === 'Confirmado') {
        if (abono.anulado_en) throw new HttpError(422, 'La venta de este crédito fue anulada: el abono ya no se confirma.');
        if (abono.monto > abono.saldo_pendiente) {
          throw new HttpError(
            422,
            `El abono (${pesos(abono.monto)}) supera el saldo pendiente (${pesos(abono.saldo_pendiente)}).`,
          );
        }
        await creditosModel.descontarSaldo(db, abono.credito_id, abono.monto);
      }
      // Rechazar uno que ya estaba confirmado (se confirmó por error): el
      // dinero se devuelve al saldo
      if (abono.estado === 'Confirmado' && cambios.estado === 'Rechazado') {
        await creditosModel.devolverSaldo(db, abono.credito_id, abono.monto);
      }
      const motivo = cambios.estado === 'Rechazado' ? cambios.motivo || 'El comprobante no se pudo validar.' : null;
      await abonosModel.actualizar(db, abono.id, [
        ['estado', cambios.estado],
        ['motivo_rechazo', motivo],
      ]);
      // La venta a crédito vale lo confirmado: se recalcula tras el cambio
      await reflejarAbonoEnVenta(db, { ventaId: abono.venta_id, cotizacionId: abono.cotizacion_id });
      await notificaciones.crear(
        cambios.estado === 'Confirmado'
          ? {
              clienteId: abono.cliente_id,
              titulo: `Abono confirmado · ${abono.numero}`,
              mensaje: `Recibimos tu abono de ${pesos(abono.monto)}. Tu saldo usable ya se actualizó.`,
              enlace: '/portal/cartera',
              tipo: 'exito',
            }
          : {
              clienteId: abono.cliente_id,
              titulo: `Abono rechazado · ${abono.numero}`,
              mensaje: `Motivo: ${motivo} Vuelve a subir el abono desde "Mi cartera".`,
              enlace: '/portal/cartera',
              tipo: 'alerta',
            },
        db,
      );
      // Correo al cliente con el resultado (si se corrige después, sale uno nuevo)
      const saldo =
        abono.saldo_pendiente +
        (cambios.estado === 'Confirmado' ? -abono.monto : abono.estado === 'Confirmado' ? abono.monto : 0);
      await correos.encolar(db, {
        clienteId: abono.cliente_id,
        tipo: cambios.estado === 'Confirmado' ? 'abono-confirmado' : 'abono-rechazado',
        referencia: abono.numero,
        datos: {
          monto: abono.monto,
          medioPago: cambios.medioPago ?? abono.metodo_pago,
          credito: abono.credito_numero,
          saldo,
          motivo,
        },
      });
    }
  });

  enviarDato(res, await abonosModel.buscarPorNumero(req.params.numero));
}

/** GET /abonos/:numero/pdf — comprobante (tirilla) de un abono confirmado. */
export async function pdf(req, res) {
  const abono = await abonosModel.buscarPorNumero(req.params.numero);
  if (!abono) throw new HttpError(404, 'El abono no existe.');
  if (abono.estado !== 'Confirmado') throw new HttpError(422, 'El comprobante solo se emite con el abono confirmado.');
  await enviarPdfAbono(res, { empresa: await empresaModel.obtener(), abono });
}
