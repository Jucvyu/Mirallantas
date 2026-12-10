import { query } from '../db.js';
import { actualizarCampos, consultarListado, POOL } from './listado.model.js';

/**
 * Modelo del reencauche por banda (tablas `reencauche` y `reencauche_llanta`).
 *
 *   reencauche          la solicitud: dónde y cuándo se revisan las llantas,
 *                       con su estado. `banda_id` y `medida` son los de la
 *                       primera línea y `cantidad`, el total de llantas.
 *   reencauche_item     cada línea pedida (como un carro): banda, medida y
 *                       cuántas llantas (migración 0045).
 *   reencauche_llanta   cada llanta revisada. Las aptas llevan banda y valor
 *                       y, cuando el cliente acepta, son la orden de
 *                       reencauche en la planta (columna `estado`).
 */

/** Nombres de la API → columnas que se pueden escribir en la solicitud. */
export const COLUMNAS = {
  fechaRevision: 'fecha_revision',
  estado: 'estado',
  cantidad: 'cantidad',
  motivoCancelacion: 'motivo_cancelacion',
};

// Resumen de las llantas de cada solicitud: cuántas sirven y cuánto vale.
// Lo rechazado en la planta no cuenta en el valor: no se cobra.
const RESUMEN = `
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS revisadas,
           COUNT(*) FILTER (WHERE l.resultado = 'Apta')::int AS aptas,
           COUNT(*) FILTER (WHERE l.resultado = 'No apta')::int AS no_aptas,
           COUNT(*) FILTER (WHERE l.estado = 'Entregada')::int AS entregadas,
           COUNT(*) FILTER (WHERE l.estado = 'Rechazada en planta')::int AS rechazadas_planta,
           COUNT(*) FILTER (WHERE l.estado IN ('Por enviar', 'En planta', 'Lista para entregar'))::int AS en_proceso,
           COUNT(*) FILTER (WHERE l.estado = 'Lista para entregar')::int AS listas,
           COUNT(*) FILTER (WHERE l.estado = 'No pagada')::int AS no_pagadas,
           -- Lo rechazado en la planta y lo que el cliente no pagó no se cobra
           COALESCE(SUM(l.precio_banda + l.mano_obra)
             FILTER (WHERE l.resultado = 'Apta' AND COALESCE(l.estado, '') NOT IN ('Rechazada en planta', 'No pagada')), 0) AS valor,
           COALESCE(SUM(l.precio_banda + l.mano_obra) FILTER (WHERE l.estado = 'Entregada'), 0) AS cobrado
      FROM reencauche_llanta l WHERE l.reencauche_id = r.id
  ) ll ON TRUE`;

const SELECT_SOLICITUD = `
  r.id, r.numero, r.cliente_id AS "clienteId", cl.nombre_completo AS cliente, cl.telefono AS "telefonoCliente",
  cl.tipo_documento AS "tipoDocumentoCliente", cl.numero_documento AS "documentoCliente",
  cl.correo AS "correoCliente", cl.direccion AS "direccionCliente",
  cl.municipio AS "municipioCliente", cl.barrio AS "barrioCliente", cl.direccion_detalle AS "detalleDireccionCliente",
  r.fecha_confirmada_en AS "fechaConfirmadaEn",
  r.banda_id AS "bandaId", b.nombre AS banda, b.diseno, b.ancho_mm AS "anchoMm",
  r.medida, r.cantidad, r.lugar, r.direccion, r.municipio, r.barrio, r.direccion_detalle AS "direccionDetalle",
  r.fecha_preferida AS "fechaPreferida",
  r.fecha_revision AS "fechaRevision", r.notas, r.estado, r.motivo_cancelacion AS "motivoCancelacion",
  r.revisado_en AS "revisadoEn", r.respondido_en AS "respondidoEn", r.creado_en AS "creadoEn",
  ll.revisadas, ll.aptas, ll.no_aptas AS "noAptas", ll.entregadas, ll.rechazadas_planta AS "rechazadasPlanta",
  ll.en_proceso AS "enProceso", ll.listas, ll.no_pagadas AS "noPagadas", ll.valor, ll.cobrado`;

const DESDE_SOLICITUD = `
  FROM reencauche r
  JOIN cliente cl ON cl.id = r.cliente_id
  JOIN banda b ON b.id = r.banda_id
  ${RESUMEN}`;

const SELECT_LLANTA = `
  l.id, l.reencauche_id AS "reencaucheId", l.posicion, l.identificador, l.medida,
  l.reencauches_previos AS "reencauchesPrevios", l.resultado, l.motivo_no_apta AS "motivoNoApta",
  l.banda_id AS "bandaId", lb.nombre AS banda, lb.diseno, lb.ancho_mm AS "anchoMm",
  l.precio_banda AS "precioBanda", l.mano_obra AS "manoObra",
  COALESCE(l.precio_banda, 0) + COALESCE(l.mano_obra, 0) AS valor,
  l.estado, l.tercero_id AS "terceroId", t.nombre_razon_social AS tercero, l.enviada_en AS "enviadaEn",
  l.motivo_planta AS "motivoPlanta", l.pago_medio AS "pagoMedio", l.pago_fecha AS "pagoFecha",
  l.pago_comprobante AS "pagoComprobante", l.lista_en AS "listaEn",
  l.no_pagada_en AS "noPagadaEn", l.motivo_no_pagada AS "motivoNoPagada",
  l.producto_id AS "productoId", lp.codigo AS "productoCodigo",
  -- Fecha máxima de garantía que fijó el asesor al emitir la cotización (migración 0057)
  to_char(l.garantia_hasta, 'YYYY-MM-DD') AS "garantiaHasta"`;

const DESDE_LLANTA = `
  FROM reencauche_llanta l
  LEFT JOIN banda lb ON lb.id = l.banda_id
  LEFT JOIN tercero t ON t.id = l.tercero_id
  LEFT JOIN producto lp ON lp.id = l.producto_id`;

/** Las líneas pedidas de varias solicitudes → Map id → [{ bandaId, banda, medida, cantidad… }]. */
async function itemsDe(ids, db = POOL) {
  const grupos = new Map(ids.map((id) => [id, []]));
  if (ids.length === 0) return grupos;
  const { rows } = await db.query(
    `SELECT i.reencauche_id AS "reencaucheId", i.posicion, i.banda_id AS "bandaId", b.nombre AS banda, b.diseno,
            b.ancho_mm AS "anchoMm", i.medida, i.cantidad
       FROM reencauche_item i JOIN banda b ON b.id = i.banda_id
      WHERE i.reencauche_id = ANY($1::int[])
      ORDER BY i.posicion`,
    [ids],
  );
  for (const item of rows) grupos.get(item.reencaucheId).push(item);
  return grupos;
}

/** Agrega a cada solicitud sus líneas pedidas y sus llantas revisadas. */
async function completar(filas, db = POOL) {
  const ids = filas.map((r) => r.id);
  // Una después de la otra: `db` puede ser la conexión de una transacción
  const items = await itemsDe(ids, db);
  const llantas = await llantasDe(ids, db);
  return filas.map((r) => ({ ...r, items: items.get(r.id), llantas: llantas.get(r.id) }));
}

/** Las llantas de varias solicitudes, agrupadas por solicitud → Map id → [llantas]. */
async function llantasDe(ids, db = POOL) {
  const grupos = new Map(ids.map((id) => [id, []]));
  if (ids.length === 0) return grupos;
  const { rows } = await db.query(
    `SELECT ${SELECT_LLANTA} ${DESDE_LLANTA} WHERE l.reencauche_id = ANY($1::int[]) ORDER BY l.posicion`,
    [ids],
  );
  const historiales = await historialDe(rows.map((l) => l.id), db);
  for (const llanta of rows) grupos.get(llanta.reencaucheId).push({ ...llanta, historial: historiales.get(llanta.id) ?? [] });
  return grupos;
}

/** Cambios de estado de varias llantas (migración 0057) → Map llantaId → [{ estado, fecha }]. */
async function historialDe(llantaIds, db = POOL) {
  const grupos = new Map();
  if (llantaIds.length === 0) return grupos;
  const { rows } = await db.query(
    `SELECT llanta_id AS "llantaId", estado, fecha FROM reencauche_llanta_historial
      WHERE llanta_id = ANY($1::int[]) ORDER BY fecha, id`,
    [llantaIds],
  );
  for (const h of rows) grupos.set(h.llantaId, [...(grupos.get(h.llantaId) ?? []), { estado: h.estado, fecha: h.fecha }]);
  return grupos;
}

// Lo que necesita atención va primero: por agendar, agendadas, por confirmar y cotizadas
const ORDEN_SOLICITUDES = `
  CASE r.estado WHEN 'Por agendar' THEN 0 WHEN 'Agendada' THEN 1 WHEN 'Por confirmar' THEN 2 WHEN 'Cotizada' THEN 3
                WHEN 'Aceptada' THEN 4 ELSE 5 END,
  r.creado_en DESC, r.id DESC`;

/** Listado del personal con búsqueda, filtro ?estado= y paginación → { filas, total } (cada una con sus líneas). */
export async function listar(parametros) {
  const resultado = await consultarListado(
    {
      select: SELECT_SOLICITUD,
      desde: DESDE_SOLICITUD,
      buscarEn: ['r.numero', 'cl.nombre_completo', 'b.nombre', 'r.medida'],
      filtros: { estado: 'r.estado' },
      columnaCliente: 'r.cliente_id',
      orden: ORDEN_SOLICITUDES,
    },
    parametros,
  );
  const items = await itemsDe(resultado.filas.map((r) => r.id));
  return { ...resultado, filas: resultado.filas.map((r) => ({ ...r, items: items.get(r.id) })) };
}

/**
 * Una solicitud con sus llantas, o null. Con `clienteId`, solo si es de ese
 * cliente (otro cliente recibe null, igual que si no existiera).
 */
export async function detalle(numero, { clienteId } = {}, db = POOL) {
  const valores = [numero];
  if (clienteId) valores.push(clienteId);
  const { rows } = await db.query(
    `SELECT ${SELECT_SOLICITUD} ${DESDE_SOLICITUD} WHERE r.numero = $1 ${clienteId ? 'AND r.cliente_id = $2' : ''}`,
    valores,
  );
  if (!rows[0]) return null;
  return (await completar(rows, db))[0];
}

/** Las solicitudes de un cliente con sus llantas (portal), las más nuevas primero. */
export async function deCliente(clienteId) {
  const { rows } = await query(
    `SELECT ${SELECT_SOLICITUD} ${DESDE_SOLICITUD} WHERE r.cliente_id = $1 ORDER BY r.creado_en DESC, r.id DESC`,
    [clienteId],
  );
  return completar(rows);
}

/**
 * Crea una solicitud con su consecutivo (REE-AAAA-NNN) y sus líneas →
 * { id, numero }. La misma banda con la misma medida se suma en una línea.
 */
export async function crear(db, s) {
  const lineas = [];
  for (const item of s.items) {
    const igual = lineas.find((l) => l.bandaId === item.bandaId && l.medida === item.medida);
    if (igual) igual.cantidad += item.cantidad;
    else lineas.push({ ...item });
  }
  const total = lineas.reduce((suma, l) => suma + l.cantidad, 0);
  const { rows } = await db.query(
    `INSERT INTO reencauche (numero, cliente_id, banda_id, medida, cantidad, lugar, direccion, fecha_preferida, notas,
                             municipio, barrio, direccion_detalle)
     VALUES (siguiente_numero('REE'), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id, numero`,
    [
      s.clienteId,
      lineas[0].bandaId,
      lineas[0].medida,
      total,
      s.lugar,
      s.lugar === 'Cliente' ? s.direccion : null,
      s.fechaPreferida,
      s.notas ?? null,
      s.lugar === 'Cliente' ? (s.municipio ?? null) : null,
      s.lugar === 'Cliente' ? (s.barrio ?? null) : null,
      s.lugar === 'Cliente' ? (s.direccionDetalle ?? null) : null,
    ],
  );
  for (const [i, l] of lineas.entries()) {
    await db.query(
      `INSERT INTO reencauche_item (reencauche_id, posicion, banda_id, medida, cantidad) VALUES ($1, $2, $3, $4, $5)`,
      [rows[0].id, i + 1, l.bandaId, l.medida, l.cantidad],
    );
  }
  return rows[0];
}

/**
 * Fila bloqueada (dentro de una transacción) con lo que necesitan las
 * reglas. Con `clienteId`, solo si es de ese cliente.
 */
export async function bloquear(db, numero, clienteId = null) {
  const { rows } = await db.query(
    `SELECT r.id, r.numero, r.estado, r.cliente_id, r.cantidad, r.fecha_revision, r.fecha_preferida, r.lugar, b.nombre AS banda
       FROM reencauche r JOIN banda b ON b.id = r.banda_id
      WHERE r.numero = $1 ${clienteId ? 'AND r.cliente_id = $2' : ''}
        FOR UPDATE OF r`,
    clienteId ? [numero, clienteId] : [numero],
  );
  return rows[0] ?? null;
}

/** Actualiza las columnas indicadas: pares [['columna', valor], …]. */
export function actualizar(db, id, pares) {
  return actualizarCampos(db, 'reencauche', id, pares);
}

/** Marca la solicitud como revisada por el usuario indicado. */
export async function marcarRevisada(db, id, usuarioId, estado, cantidad) {
  await db.query(
    `UPDATE reencauche SET estado = $2, cantidad = $3, revisado_en = now(), revisado_por = $4 WHERE id = $1`,
    [id, estado, cantidad, usuarioId],
  );
}

/** Registra la respuesta del cliente a la cotización. */
export async function marcarRespondida(db, id, estado) {
  await db.query('UPDATE reencauche SET estado = $2, respondido_en = now() WHERE id = $1', [id, estado]);
}

/**
 * Cambia las llantas revisadas de una solicitud por las indicadas (en su
 * orden). El ID de cada llanta lo asigna el sistema: el número de la
 * solicitud y su posición (REE-2026-001-1, REE-2026-001-2…).
 */
export async function reemplazarLlantas(db, { id: reencaucheId, numero }, llantas) {
  await db.query('DELETE FROM reencauche_llanta WHERE reencauche_id = $1', [reencaucheId]);
  for (const [i, l] of llantas.entries()) {
    const apta = l.resultado === 'Apta';
    await db.query(
      `INSERT INTO reencauche_llanta (reencauche_id, posicion, identificador, medida, reencauches_previos, resultado,
                                      motivo_no_apta, banda_id, precio_banda, mano_obra, garantia_hasta)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        reencaucheId,
        i + 1,
        `${numero}-${i + 1}`,
        l.medida,
        l.reencauchesPrevios ?? 0,
        l.resultado,
        apta ? null : l.motivoNoApta,
        apta ? l.bandaId : null,
        apta ? l.precioBanda : null,
        apta ? l.manoObra : null,
        apta ? (l.garantiaHasta ?? null) : null,
      ],
    );
  }
}

/** Al aceptar, cada llanta apta queda como orden "Por enviar". Devuelve cuántas. */
export async function abrirOrdenes(db, reencaucheId) {
  const { rowCount } = await db.query(
    `UPDATE reencauche_llanta SET estado = 'Por enviar' WHERE reencauche_id = $1 AND resultado = 'Apta'`,
    [reencaucheId],
  );
  return rowCount;
}

// ---- Órdenes en la reencauchadora ----------------------------------------------

const SELECT_ORDEN = `${SELECT_LLANTA}, r.numero AS reencauche, r.cliente_id AS "clienteId", cl.nombre_completo AS cliente,
  cl.telefono AS "telefonoCliente", r.lugar, r.direccion, r.municipio, r.barrio, r.direccion_detalle AS "direccionDetalle",
  -- Cuándo se aceptó la cotización (la fecha de la orden, para el reporte por fechas)
  COALESCE(r.respondido_en, r.revisado_en, r.creado_en) AS "aceptadaEn"`;

const DESDE_ORDEN = `${DESDE_LLANTA}
  JOIN reencauche r ON r.id = l.reencauche_id
  JOIN cliente cl ON cl.id = r.cliente_id`;

/** Listado de órdenes (llantas aceptadas) con búsqueda y filtro ?estado= → { filas, total } */
export function listarOrdenes(parametros) {
  return consultarListado(
    {
      select: SELECT_ORDEN,
      desde: `${DESDE_ORDEN}`,
      buscarEn: ['r.numero', 'cl.nombre_completo', 'l.identificador', 'lb.nombre', 't.nombre_razon_social'],
      // Solo las llantas que el cliente aceptó (las demás no tienen orden)
      filtros: { estado: 'l.estado', conOrden: "(l.estado IS NOT NULL)" },
      orden: `CASE l.estado WHEN 'Lista para entregar' THEN 0 WHEN 'Por enviar' THEN 1 WHEN 'En planta' THEN 2 ELSE 3 END,
              r.numero DESC, l.posicion`,
    },
    { ...parametros, conOrden: 'true' },
  );
}

/** Una orden por id, o null. */
export async function orden(id, db = POOL) {
  const { rows } = await db.query(`SELECT ${SELECT_ORDEN} ${DESDE_ORDEN} WHERE l.id = $1 AND l.estado IS NOT NULL`, [id]);
  return rows[0] ?? null;
}

/** Orden bloqueada (dentro de una transacción), o null si no existe o aún no es orden. */
export async function bloquearOrden(db, id) {
  const { rows } = await db.query(
    `SELECT l.id, l.posicion, l.identificador, l.estado, l.precio_banda + l.mano_obra AS valor,
            l.medida, l.reencauches_previos, b.nombre AS banda, b.tipo_vehiculo_id,
            r.numero, r.cliente_id
       FROM reencauche_llanta l JOIN reencauche r ON r.id = l.reencauche_id
       LEFT JOIN banda b ON b.id = l.banda_id
      WHERE l.id = $1 AND l.estado IS NOT NULL
        FOR UPDATE OF l`,
    [id],
  );
  return rows[0] ?? null;
}

/** Actualiza las columnas de una orden: pares [['columna', valor], …]. */
export function actualizarOrden(db, id, pares) {
  return actualizarCampos(db, 'reencauche_llanta', id, pares);
}

/** La planta la devolvió reencauchada: desde hoy cuenta el plazo para que el cliente la pague. */
export async function marcarLista(db, id) {
  await db.query(`UPDATE reencauche_llanta SET estado = 'Lista para entregar', lista_en = CURRENT_DATE WHERE id = $1`, [id]);
}

/** El cliente no la pagó: queda "No pagada" y ligada al producto con que entra al catálogo. */
export async function marcarNoPagada(db, id, { motivo, productoId }) {
  await db.query(
    `UPDATE reencauche_llanta
        SET estado = 'No pagada', no_pagada_en = CURRENT_DATE, motivo_no_pagada = $2, producto_id = $3
      WHERE id = $1`,
    [id, motivo, productoId],
  );
}

/** Ids de las llantas que llevan `dias` o más "Lista para entregar" sin pago. */
export async function listasVencidas(db, dias) {
  const { rows } = await db.query(
    `SELECT id FROM reencauche_llanta
      WHERE estado = 'Lista para entregar' AND lista_en <= CURRENT_DATE - $1::int
      ORDER BY id`,
    [dias],
  );
  return rows.map((r) => r.id);
}

/** La llanta sale hoy hacia la reencauchadora indicada. */
export async function registrarEnvio(db, id, terceroId) {
  await db.query(
    `UPDATE reencauche_llanta SET estado = 'En planta', tercero_id = $2, enviada_en = CURRENT_DATE WHERE id = $1`,
    [id, terceroId],
  );
}

/**
 * La llanta se entrega hoy al cliente y se cobra con el medio indicado (con
 * su comprobante, si se pagó por transferencia).
 */
export async function registrarEntrega(db, id, { medio, comprobante, usuarioId }) {
  await db.query(
    `UPDATE reencauche_llanta
        SET estado = 'Entregada', pago_medio = $2, pago_fecha = CURRENT_DATE, cobrada_por = $3, pago_comprobante = $4
      WHERE id = $1`,
    [id, medio, usuarioId, comprobante ?? null],
  );
}
