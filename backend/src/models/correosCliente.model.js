import { query } from '../db.js';
import { POOL } from './listado.model.js';

/**
 * Cola de correos al cliente (tabla `correo_cliente`, migración 0055).
 *
 * Los controladores ponen el correo en cola con `encolar(db, …)` dentro de
 * la misma transacción del cambio (si la transacción falla, el correo no
 * existe). Después utils/envioCorreosCliente.js los envía y reintenta.
 */

/**
 * Pone un correo en cola. `clave` (opcional) evita encolar dos veces el
 * mismo aviso (p. ej. una petición repetida).
 *
 *   await correos.encolar(db, { clienteId, tipo: 'pago-subido', referencia: 'PED-2026-001', datos: { monto } });
 */
export async function encolar(db, { clienteId, tipo, referencia, datos = {}, clave = null }) {
  await db.query(
    `INSERT INTO correo_cliente (cliente_id, tipo, referencia, datos, clave)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (clave) DO NOTHING`,
    [clienteId, tipo, referencia, JSON.stringify(datos), clave],
  );
}

/**
 * Toma el siguiente correo pendiente (corre su próximo intento 10 minutos,
 * por si el proceso se cae a mitad) o null si no hay.
 */
export async function tomarSiguiente() {
  const { rows } = await query(
    `UPDATE correo_cliente c SET intentos = intentos + 1, proximo_intento = now() + interval '10 minutes'
      WHERE c.id = (
        SELECT id FROM correo_cliente
         WHERE estado = 'Pendiente' AND proximo_intento <= now()
         ORDER BY proximo_intento, id
         LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING c.id, c.cliente_id AS "clienteId", c.tipo, c.referencia, c.datos, c.intentos`,
  );
  return rows[0] ?? null;
}

/** Deja el correo en su estado final (Enviado, Sin correo o Fallido). */
export async function cerrar(id, estado, { correo = null, error = null } = {}) {
  await query(
    `UPDATE correo_cliente SET estado = $2, correo = COALESCE($3, correo), ultimo_error = $4,
            enviado_en = CASE WHEN $2 = 'Enviado' THEN now() ELSE enviado_en END
      WHERE id = $1`,
    [id, estado, correo, error],
  );
}

/** Falló el envío: se reintenta en `minutos` o queda "Fallido" si fue el último intento. */
export async function reintentar(id, { ultimo, error, minutos }) {
  await query(
    `UPDATE correo_cliente SET estado = $2, ultimo_error = $3, proximo_intento = now() + make_interval(mins => $4)
      WHERE id = $1`,
    [id, ultimo ? 'Fallido' : 'Pendiente', String(error).slice(0, 300), minutos],
  );
}

/** Correos de un cliente (para soporte y pruebas), del más nuevo al más viejo. */
export async function deCliente(clienteId, db = POOL) {
  const { rows } = await db.query(
    `SELECT id, tipo, referencia, datos, estado, correo, intentos, ultimo_error AS "ultimoError", creado_en AS "creadoEn"
       FROM correo_cliente WHERE cliente_id = $1 ORDER BY id DESC`,
    [clienteId],
  );
  return rows;
}
