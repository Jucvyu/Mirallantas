import { z } from 'zod';
import {
  fecha,
  idRelacion,
  imagen,
  listadoCon,
  metodoPago,
  pesos,
  pesosPositivos,
  textoExplicado,
} from './comunes.validator.js';

/** GET /ventas */
export const esquemaListado = listadoCon(['estado', 'estadoEntrega', 'metodoPago', 'clienteId']);

/** POST /ventas — venta directa (sin cotización). */
export const esquemaNueva = z.object({
  clienteId: idRelacion,
  proveedorId: idRelacion.nullable().optional(),
  terceroId: idRelacion.nullable().optional(),
  fecha,
  metodoPago,
  // A crédito es el valor de los productos: el interés lo calcula la API con
  // el porcentaje configurado (si llega `interes`, se ignora)
  total: pesosPositivos('Indica el valor de la venta.'),
  interes: pesos.optional(),
  cuotaInicial: pesos.optional(),
  comprobante: imagen.nullable().optional(),
});

/** POST /ventas/:numero/anular — el motivo es obligatorio (queda en el historial). */
export const esquemaAnulacion = z.strictObject({
  motivo: textoExplicado(300),
});
