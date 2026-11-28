import { actualizarCampos, consultarListado, consultarPorNumero, POOL, SELECT_LINEA } from './listado.model.js';

/**
 * Modelo de ventas (tablas `venta` y `venta_detalle`).
 */

const VENTA = {
  select: `
    v.id, v.numero, v.fecha, v.metodo_pago AS "metodoPago", v.interes,
    COALESCE(v.interes_porcentaje, cr.interes_porcentaje) AS "interesPorcentaje", v.total,
    v.cuota_inicial AS "cuotaInicial", v.estado, v.estado_entrega AS "estadoEntrega",
    v.comprobante_url AS "comprobanteUrl",
    -- Anulación (migración 0051): quién, cuándo y por qué
    v.anulada_en AS "anuladaEn", v.motivo_anulacion AS "motivoAnulacion", ua.nombre AS "anuladaPor",
    -- Envío del comprobante por correo (migración 0053)
    ec.estado AS "envioComprobante", ec.enviado_en AS "comprobanteEnviadoEn",
    v.cliente_id AS "clienteId", cl.nombre_completo AS cliente,
    cl.tipo_documento AS "clienteTipoDocumento", cl.numero_documento AS "clienteDocumento",
    co.numero AS cotizacion,
    cr.numero AS credito,
    v.proveedor_id AS "proveedorId", pr.nombre_razon_social AS proveedor,
    v.tercero_id AS "terceroId", te.nombre_razon_social AS tercero,
    -- Venta que nació al cobrar una llanta reencauchada (migración 0047)
    re.numero AS reencauche, rl.identificador AS "llantaReencauche",
    -- Lo vendido, lo cobrado y lo que falta. De contado coinciden; a crédito
    -- la venta vale lo cobrado (abonos confirmados) y el resto es el saldo
    -- del crédito, hasta completar el monto pactado.
    COALESCE(cr.monto_total, v.total) AS "totalVendido",
    v.total AS cobrado,
    COALESCE(cr.saldo_pendiente, 0) AS saldo`,
  desde: `
    FROM venta v
    JOIN cliente cl ON cl.id = v.cliente_id
    LEFT JOIN cotizacion co ON co.id = v.cotizacion_id
    LEFT JOIN credito cr ON cr.venta_id = v.id
    LEFT JOIN proveedor pr ON pr.id = v.proveedor_id
    LEFT JOIN tercero te ON te.id = v.tercero_id
    LEFT JOIN reencauche_llanta rl ON rl.id = v.reencauche_llanta_id
    LEFT JOIN reencauche re ON re.id = rl.reencauche_id
    LEFT JOIN usuario ua ON ua.id = v.anulada_por
    LEFT JOIN envio_comprobante ec ON ec.venta_id = v.id`,
  columnaCliente: 'v.cliente_id',
  columnaNumero: 'v.numero',
};


/** Listado → { filas, total }. `clienteId` limita a las de un cliente. */
export function listar(parametros) {
  return consultarListado(
    {
      ...VENTA,
      buscarEn: ['v.numero', 'cl.nombre_completo', 'co.numero', 're.numero', 'rl.identificador'],
      filtros: { estado: 'v.estado', estadoEntrega: 'v.estado_entrega', metodoPago: 'v.metodo_pago', clienteId: 'v.cliente_id' },
      orden: 'v.fecha DESC, v.id DESC',
    },
    parametros,
  );
}

/** Una venta por número (ver consultarPorNumero para las opciones). */
export function buscarPorNumero(numero, opciones = {}, db = POOL) {
  return consultarPorNumero(VENTA, numero, { ...opciones, que: 'La venta' }, db);
}

/** Líneas de detalle de una venta. */
export async function lineas(ventaId, db = POOL) {
  const { rows } = await db.query(
    `SELECT ${SELECT_LINEA}
       FROM venta_detalle d
       LEFT JOIN producto p ON p.id = d.producto_id
      WHERE d.venta_id = $1 ORDER BY d.id`,
    [ventaId],
  );
  return rows;
}

/**
 * Venta directa (sin cotización ni líneas). Se registra cuando ya se hizo:
 * nace "Completada" (como ya no se edita, no tendría otra forma de
 * completarse). Devuelve su número.
 */
export async function crearDirecta(v, db = POOL) {
  const { rows } = await db.query(
    `INSERT INTO venta (numero, cliente_id, proveedor_id, tercero_id, fecha, metodo_pago,
                        interes, interes_porcentaje, total, cuota_inicial, comprobante_url, estado)
     VALUES (siguiente_numero('VEN'), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Completada')
     RETURNING numero`,
    [
      v.clienteId,
      v.proveedorId ?? null,
      v.terceroId ?? null,
      v.fecha,
      v.metodoPago,
      v.interes,
      v.interesPorcentaje ?? null,
      v.total,
      v.cuotaInicial,
      v.comprobante ?? null,
    ],
  );
  return rows[0].numero;
}

/**
 * Anula una venta: guarda quién, cuándo y por qué. No borra nada (sus
 * líneas, pagos y abonos quedan en el historial).
 */
export async function anular(db, id, { usuarioId, motivo }) {
  await db.query(
    `UPDATE venta SET estado = 'Anulada', anulada_en = now(), anulada_por = $2, motivo_anulacion = $3
      WHERE id = $1`,
    [id, usuarioId ?? null, motivo],
  );
}

/**
 * Venta de una llanta reencauchada que se acaba de cobrar: de contado,
 * completada y con la línea del servicio "Reencauche" por lo cobrado. La
 * arma la base (función venta_de_reencauche, migración 0047). Devuelve su id.
 */
export async function crearDeReencauche(db, llantaId) {
  const { rows } = await db.query('SELECT venta_de_reencauche($1) AS id', [llantaId]);
  return rows[0].id;
}

/** Venta que ya nació de la cotización → { id, estado } o undefined. */
export async function deCotizacion(db, cotizacionId) {
  const { rows } = await db.query('SELECT id, estado FROM venta WHERE cotizacion_id = $1', [cotizacionId]);
  return rows[0];
}

/**
 * Venta de una cotización (`c` es la fila de la cotización): copia sus
 * valores y todas sus líneas. Nace "Pendiente" al aprobarse el pago y
 * "Completada" si la cotización ya se completó.
 */
export async function crearDesdeCotizacion(db, c, estado = 'Completada') {
  const { rows } = await db.query(
    `INSERT INTO venta (numero, cliente_id, cotizacion_id, proveedor_id, fecha, metodo_pago,
                        interes, total, cuota_inicial, estado, estado_entrega, interes_porcentaje)
     VALUES (siguiente_numero('VEN'), $1, $2, $3, CURRENT_DATE, $4, $5, $6, $7, $9, $8, $10)
     RETURNING id`,
    [
      c.cliente_id,
      c.id,
      c.proveedor_id,
      c.metodo_pago,
      c.interes,
      c.total,
      c.cuota_inicial,
      c.estado_entrega,
      estado,
      c.interes_porcentaje ?? null,
    ],
  );
  await copiarLineas(db, rows[0].id, c.id);
  return rows[0].id;
}

/**
 * Deja en la venta las líneas de su cotización que ya tienen precio. A crédito
 * la venta puede nacer antes de que se le ponga precio a un reencauche: al
 * completarse la cotización se vuelven a copiar para que queden todas.
 */
export async function copiarLineas(db, ventaId, cotizacionId) {
  await db.query('DELETE FROM venta_detalle WHERE venta_id = $1', [ventaId]);
  await db.query(
    `INSERT INTO venta_detalle (venta_id, tipo, producto_id, servicio_id, descripcion, medida,
                                cantidad, precio_unitario, subtotal)
     SELECT $1, tipo, producto_id, servicio_id, descripcion, medida, cantidad, precio_unitario, subtotal
       FROM cotizacion_detalle WHERE cotizacion_id = $2 AND precio_unitario IS NOT NULL
      ORDER BY id`,
    [ventaId, cotizacionId],
  );
}

/**
 * Venta de un crédito sin cotización (una solicitud suelta): sin líneas, vale
 * lo que se vaya abonando. Queda ligada al crédito para recibir sus abonos.
 */
export async function crearDeCredito(db, { creditoNumero, clienteId }) {
  const { rows } = await db.query(
    `INSERT INTO venta (numero, cliente_id, metodo_pago, total, estado)
     VALUES (siguiente_numero('VEN'), $1, 'Crédito', 0, 'Completada')
     RETURNING id`,
    [clienteId],
  );
  await db.query('UPDATE credito SET venta_id = $1 WHERE numero = $2', [rows[0].id, creditoNumero]);
  return rows[0].id;
}

/**
 * A crédito, la venta vale lo efectivamente pagado: fija su total en la suma
 * de los abonos CONFIRMADOS del crédito de esa cotización (la cuota inicial y
 * los abonos posteriores). Se llama al crear la venta y cada vez que un abono
 * se confirma o se rechaza. Para las de contado no cambia nada (no tienen
 * abonos). Solo afecta ventas ligadas a una cotización a crédito.
 */
export async function recalcularTotalCredito(db, ventaId) {
  // Solo toca la venta si tiene un crédito ligado (es una venta a crédito);
  // una venta de contado no tiene crédito y conserva su total.
  await db.query(
    `UPDATE venta v
        SET total = COALESCE((
              SELECT SUM(a.monto) FROM abono a
               WHERE a.credito_id = cr.id AND a.estado = 'Confirmado'
            ), 0)
       FROM credito cr
      WHERE cr.venta_id = v.id AND v.id = $1`,
    [ventaId],
  );
}

/** Actualiza las columnas indicadas: pares [['columna', valor], …]. */
export function actualizar(db, id, pares) {
  return actualizarCampos(db, 'venta', id, pares);
}
