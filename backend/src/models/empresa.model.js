import { query } from '../db.js';

/**
 * Modelo de la empresa (tabla `empresa`, una sola fila con id = 1).
 * Nace vacía: los datos reales los registra un administrador desde
 * "Configuración → Empresa". Lo que no esté registrado no se imprime.
 */

const SELECCION = `
  nombre, razon_social AS "razonSocial", nit, direccion, ciudad AS municipio, departamento,
  telefono, whatsapp, correo, info_adicional AS "infoAdicional",
  logo_url AS "logoUrl", actualizado_en AS "actualizadoEn"`;

/** Datos de la empresa, o null si todavía no se han registrado. */
export async function obtener(db = { query }) {
  const { rows } = await db.query(`SELECT ${SELECCION} FROM empresa WHERE id = 1`);
  const fila = rows[0];
  // `ciudad` se mantiene por compatibilidad con quien ya la leía
  return fila ? { ...fila, ciudad: fila.municipio } : null;
}

/** Crea o reemplaza los datos de la empresa. Devuelve los datos guardados. */
export async function guardar(d) {
  await query(
    `INSERT INTO empresa (id, nombre, razon_social, nit, direccion, ciudad, departamento, telefono,
                          whatsapp, correo, info_adicional, logo_url, actualizado_en)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
     ON CONFLICT (id) DO UPDATE SET
       nombre = EXCLUDED.nombre, razon_social = EXCLUDED.razon_social, nit = EXCLUDED.nit,
       direccion = EXCLUDED.direccion, ciudad = EXCLUDED.ciudad, departamento = EXCLUDED.departamento,
       telefono = EXCLUDED.telefono, whatsapp = EXCLUDED.whatsapp, correo = EXCLUDED.correo,
       info_adicional = EXCLUDED.info_adicional, logo_url = EXCLUDED.logo_url, actualizado_en = now()`,
    [
      d.nombre,
      d.razonSocial ?? null,
      d.nit ?? null,
      d.direccion ?? null,
      d.municipio ?? null,
      d.departamento ?? null,
      d.telefono ?? null,
      d.whatsapp ?? null,
      d.correo ?? null,
      d.infoAdicional ?? null,
      d.logoUrl ?? null,
    ],
  );
  return obtener();
}
