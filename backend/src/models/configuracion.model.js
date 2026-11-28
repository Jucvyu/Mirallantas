import { query } from '../db.js';
import { HttpError } from '../errores.js';

/**
 * Modelo de la configuración del negocio (tabla `configuracion`, fila
 * id = 1) y de los municipios de destino (tabla `municipio`).
 */

// ---- Parámetros ------------------------------------------------------------

/** { interesCreditoPorcentaje, actualizadoEn, actualizadoPor } */
export async function obtener(db = { query }) {
  const { rows } = await db.query(
    `SELECT c.interes_credito_porcentaje AS "interesCreditoPorcentaje", c.actualizado_en AS "actualizadoEn",
            u.nombre AS "actualizadoPor"
       FROM configuracion c LEFT JOIN usuario u ON u.id = c.actualizado_por
      WHERE c.id = 1`,
  );
  return rows[0] ?? { interesCreditoPorcentaje: 0, actualizadoEn: null, actualizadoPor: null };
}

/** Porcentaje de interés vigente para los créditos nuevos (p. ej. 3.3). */
export async function interesCredito(db = { query }) {
  return (await obtener(db)).interesCreditoPorcentaje;
}

/** Cambia el porcentaje de interés (solo afecta a los créditos que se creen después). */
export async function guardarInteres(porcentaje, usuarioId) {
  await query(
    `UPDATE configuracion SET interes_credito_porcentaje = $1, actualizado_en = now(), actualizado_por = $2
      WHERE id = 1`,
    [porcentaje, usuarioId ?? null],
  );
  return obtener();
}

// ---- Municipios --------------------------------------------------------------

const SELECT_MUNICIPIO = `id, nombre, departamento, entrega_gratis AS "entregaGratis", activo`;

/** Municipios (todos, o solo los activos), en orden alfabético. */
export async function municipios({ soloActivos = false } = {}) {
  const { rows } = await query(
    `SELECT ${SELECT_MUNICIPIO} FROM municipio ${soloActivos ? 'WHERE activo' : ''}
      ORDER BY entrega_gratis DESC, nombre`,
  );
  return rows;
}

/** Quita tildes y mayúsculas para comparar nombres de municipio. */
export const normalizarMunicipio = (nombre) =>
  String(nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

/**
 * ¿El municipio tiene entrega gratis? Compara sin tildes ni mayúsculas con
 * los municipios activos. Devuelve { entregaGratis, municipio } con el nombre
 * oficial si está en la lista, o el que se escribió si no.
 */
export async function cobertura(nombre, db = { query }) {
  const { rows } = await db.query(`SELECT nombre, entrega_gratis FROM municipio WHERE activo`);
  const buscado = normalizarMunicipio(nombre);
  const fila = rows.find((m) => normalizarMunicipio(m.nombre) === buscado);
  return { municipio: fila?.nombre ?? String(nombre ?? '').trim(), entregaGratis: Boolean(fila?.entrega_gratis) };
}

/** Error legible si el nombre ya existe (índice único sin mayúsculas). */
function traducirDuplicado(error) {
  if (error.code === '23505') throw new HttpError(409, 'Ese municipio ya está en la lista.');
  throw error;
}

export async function crearMunicipio({ nombre, departamento, entregaGratis, activo = true }) {
  try {
    const { rows } = await query(
      `INSERT INTO municipio (nombre, departamento, entrega_gratis, activo) VALUES ($1, $2, $3, $4)
       RETURNING ${SELECT_MUNICIPIO}`,
      [nombre, departamento ?? 'Antioquia', entregaGratis ?? false, activo],
    );
    return rows[0];
  } catch (error) {
    return traducirDuplicado(error);
  }
}

export async function actualizarMunicipio(id, cambios) {
  const columnas = { nombre: 'nombre', departamento: 'departamento', entregaGratis: 'entrega_gratis', activo: 'activo' };
  const pares = Object.entries(cambios).filter(([k, v]) => columnas[k] && v !== undefined);
  if (pares.length === 0) throw new HttpError(422, 'No hay cambios para guardar.');
  try {
    const { rows } = await query(
      `UPDATE municipio SET ${pares.map(([k], i) => `${columnas[k]} = $${i + 2}`).join(', ')}
        WHERE id = $1 RETURNING ${SELECT_MUNICIPIO}`,
      [id, ...pares.map(([, v]) => v)],
    );
    if (!rows[0]) throw new HttpError(404, 'El municipio no existe.');
    return rows[0];
  } catch (error) {
    return traducirDuplicado(error);
  }
}

export async function eliminarMunicipio(id) {
  const { rowCount } = await query('DELETE FROM municipio WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'El municipio no existe.');
}
