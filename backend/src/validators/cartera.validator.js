import { z } from 'zod';
import { estadosDe, PLAZOS_CREDITO } from '../reglas.js';
import {
  idRelacion,
  imagen,
  listadoCon,
  medioPago,
  objetoEstricto,
  pesos,
  pesosPositivos,
  textoExplicadoOpcional,
  textoOpcional,
} from './comunes.validator.js';

/** Plazo del crédito: solo los que maneja la empresa (30, 60 o 90 días). */
const plazo = z.coerce
  .number()
  .int()
  .refine((p) => PLAZOS_CREDITO.includes(p), { error: `El plazo debe ser de ${PLAZOS_CREDITO.join(', ')} días.` });

// ---- Créditos -----------------------------------------------------------------

export const esquemaListadoCreditos = listadoCon(['clienteId']);

/** POST /creditos — financia una cotización completada. */
export const esquemaCredito = z.object({
  cotizacion: z.string().trim().min(1, 'Selecciona la cotización que se va a financiar.').max(30),
  montoTotal: pesosPositivos('Indica el monto del crédito.'),
  plazoDias: plazo,
});

/** PATCH /creditos/:numero */
export const esquemaActivoCredito = z.strictObject({ activo: z.boolean() });

// ---- Abonos -------------------------------------------------------------------

export const esquemaListadoAbonos = listadoCon(['estado', 'medioPago', 'credito']);

/** GET /abonos/facturas */
export const esquemaFacturas = z.object({ clienteId: idRelacion.optional() });

/**
 * POST /abonos — abono del asesor sobre una factura (venta a crédito).
 *
 * Un solo medio (`medioPago`: Efectivo o Transferencia) o pago mixto
 * (`medioPago: 'Mixto'` con `montoEfectivo` y `montoTransferencia`, cuya suma
 * debe ser igual al monto). El comprobante de la transferencia es opcional
 * para el asesor (él ya vio el pago); si lo adjunta, queda guardado.
 */
export const esquemaAbonoFactura = z
  .object({
    factura: z.string().trim().regex(/^VEN-\d{4}-\d{3,}$/, 'Selecciona una factura de la lista.'),
    monto: pesosPositivos('Indica el monto pagado.'),
    // Efectivo, Transferencia o Mixto: el controlador rechaza los demás con un mensaje claro
    medioPago,
    montoEfectivo: pesos.optional(),
    montoTransferencia: pesos.optional(),
    comprobante: imagen.nullable().optional(),
  })
  .superRefine((d, ctx) => {
    if (d.medioPago !== 'Mixto') return;
    if (d.montoEfectivo === undefined || d.montoTransferencia === undefined) {
      ctx.addIssue({ code: 'custom', path: ['montoEfectivo'], message: 'En el pago mixto indica cuánto fue en efectivo y cuánto por transferencia.' });
      return;
    }
    if (d.montoEfectivo === 0 || d.montoTransferencia === 0) {
      ctx.addIssue({ code: 'custom', path: ['montoEfectivo'], message: 'Si todo se pagó con un solo medio, elige ese medio en vez de "mixto".' });
    }
    if (d.montoEfectivo + d.montoTransferencia !== d.monto) {
      ctx.addIssue({ code: 'custom', path: ['montoTransferencia'], message: 'El efectivo más la transferencia deben sumar el total del abono.' });
    }
  });

/** POST /creditos/:numero/abonos */
export const esquemaAbono = z.object({
  monto: pesosPositivos('Indica el monto pagado.'),
  medioPago,
  comprobante: imagen.nullable().optional(),
});

/** PATCH /abonos/:numero — confirmar, rechazar o corregir uno pendiente. */
export const esquemaCambioAbono = objetoEstricto(
  {
    estado: z.enum(estadosDe('abono')).optional(),
    // Mientras está pendiente se puede corregir lo que se digitó
    monto: pesosPositivos('El monto debe ser mayor que cero.').optional(),
    medioPago: medioPago.optional(),
    // Por qué se rechaza: el cliente lo ve y vuelve a subir el abono
    motivo: textoExplicadoOpcional(80),
  },
  'Este campo no se puede modificar en un abono.',
);

// ---- Solicitudes de crédito -----------------------------------------------------

export const esquemaListadoSolicitudes = listadoCon(['estado']);

/** POST /solicitudes-credito */
export const esquemaSolicitud = z.object({
  clienteId: idRelacion.optional(),
  monto: pesosPositivos('Indica el monto que necesitas.'),
  plazoDias: plazo,
});

/** PATCH /solicitudes-credito/:numero — el asesor aprueba o rechaza. */
export const esquemaRevision = z.strictObject({
  estado: z.enum(estadosDe('solicitudCredito')),
  motivo: textoExplicadoOpcional(80),
});
