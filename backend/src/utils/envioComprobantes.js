import { config } from '../config.js';
import { query } from '../db.js';
import * as clientesModel from '../models/clientes.model.js';
import * as empresaModel from '../models/empresa.model.js';
import * as notificaciones from '../models/notificaciones.model.js';
import * as ventasModel from '../models/ventas.model.js';
import { pesos } from '../reglas.js';
import { pdfVentaEnBytes } from '../views/pdf.view.js';
import { enviarCorreo } from './correo.js';

/**
 * Envío del comprobante de venta (cola `envio_comprobante`, migración 0053).
 *
 * La base pone la venta en cola en la misma transacción en que queda
 * "Completada"; aquí, ya fuera de esa transacción, se toma cada pendiente,
 * se arma el PDF y se envía al correo del cliente, con un aviso en su portal
 * (las notificaciones llegan al instante por Socket.IO). Así:
 *   · solo se envía lo que de verdad quedó guardado;
 *   · un fallo del correo nunca deshace ni duplica la venta;
 *   · cada envío queda registrado (enviado, sin correo o fallido) y se
 *     reintenta con esperas crecientes hasta MAX_INTENTOS.
 * `FOR UPDATE SKIP LOCKED` evita que dos procesos envíen la misma venta.
 */

export const MAX_INTENTOS = 5;

/** Espera antes del siguiente intento: 1, 5, 15 y 60 minutos. */
const ESPERAS_MIN = [1, 5, 15, 60];

let enCurso = null;

/**
 * Procesa los envíos pendientes. Si ya hay una pasada en curso, devuelve la
 * misma promesa (no se pisan). Nunca lanza: los errores quedan en la cola.
 */
export function procesarEnvios() {
  if (!enCurso) {
    enCurso = procesar()
      .catch((e) => {
        if (!config.esPrueba) console.error('No se pudieron procesar los comprobantes por enviar:', e.message);
      })
      .finally(() => {
        enCurso = null;
      });
  }
  return enCurso;
}

async function procesar() {
  for (let vuelta = 0; vuelta < 50; vuelta += 1) {
    const hecho = await enviarSiguiente();
    if (!hecho) return;
  }
}

/** Toma el siguiente envío pendiente y lo resuelve. Devuelve false si no había. */
async function enviarSiguiente() {
  // La fila queda "tomada" (se corre su próximo intento) en una sola consulta
  const { rows } = await query(
    `UPDATE envio_comprobante e SET intentos = intentos + 1, proximo_intento = now() + interval '10 minutes'
      WHERE e.id = (
        SELECT id FROM envio_comprobante
         WHERE estado = 'Pendiente' AND proximo_intento <= now()
         ORDER BY proximo_intento, id
         LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING e.id, e.venta_id, e.intentos`,
  );
  const envio = rows[0];
  if (!envio) return false;

  try {
    const { rows: ventas } = await query('SELECT numero FROM venta WHERE id = $1', [envio.venta_id]);
    const venta = await ventasModel.buscarPorNumero(ventas[0].numero);
    // Anulada antes de enviarse: ya no se manda
    if (venta.estado === 'Anulada') {
      await cerrar(envio.id, 'Fallido', { error: 'La venta se anuló antes de enviar el comprobante.' });
      return true;
    }
    const [lineas, cliente, empresa] = await Promise.all([
      ventasModel.lineas(venta.id),
      clientesModel.paraDocumento(venta.clienteId),
      empresaModel.obtener(),
    ]);

    // Aviso en el portal del cliente (aunque no tenga correo), solo la primera vez
    if (envio.intentos === 1) await notificaciones.crear({
      clienteId: venta.clienteId,
      titulo: `Comprobante de venta · ${venta.numero}`,
      mensaje: `Tu compra por ${pesos(venta.total)} quedó registrada. Descarga el comprobante desde "Mis pedidos".`,
      enlace: '/portal/pedidos',
      tipo: 'exito',
    });

    if (!cliente?.correo) {
      await cerrar(envio.id, 'Sin correo', { error: 'El cliente no tiene correo registrado.' });
      return true;
    }

    const pdf = await pdfVentaEnBytes({ empresa, venta, cliente, lineas });
    const nombreEmpresa = empresa?.nombre ?? 'MiraLlantas';
    await enviarCorreo({
      para: cliente.correo,
      asunto: `${nombreEmpresa} · Comprobante de venta ${venta.numero}`,
      texto: [
        `Hola, ${cliente.nombre}.`,
        '',
        `Gracias por tu compra. Adjuntamos el comprobante de la venta ${venta.numero} del ${String(venta.fecha).slice(0, 10)}, por ${pesos(venta.total)}.`,
        'También puedes descargarlo cuando quieras desde tu portal, en "Mis pedidos".',
        '',
        nombreEmpresa,
        [empresa?.telefono, empresa?.whatsapp ? `WhatsApp ${empresa.whatsapp}` : null, empresa?.correo].filter(Boolean).join(' · '),
      ]
        .filter((l) => l !== null)
        .join('\n'),
      adjuntos: [{ nombre: `Comprobante-${venta.numero}.pdf`, contenido: pdf }],
    });
    await cerrar(envio.id, 'Enviado', { correo: cliente.correo });
  } catch (error) {
    const ultimo = envio.intentos >= MAX_INTENTOS;
    const espera = ESPERAS_MIN[Math.min(envio.intentos - 1, ESPERAS_MIN.length - 1)];
    await query(
      `UPDATE envio_comprobante SET estado = $2, ultimo_error = $3, proximo_intento = now() + make_interval(mins => $4)
        WHERE id = $1`,
      [envio.id, ultimo ? 'Fallido' : 'Pendiente', String(error.message).slice(0, 300), espera],
    );
    if (!config.esPrueba) console.error(`No se pudo enviar el comprobante (envío ${envio.id}):`, error.message);
  }
  return true;
}

/** Deja el envío en su estado final. */
async function cerrar(id, estado, { correo = null, error = null } = {}) {
  await query(
    `UPDATE envio_comprobante SET estado = $2, correo = COALESCE($3, correo), ultimo_error = $4,
            enviado_en = CASE WHEN $2 = 'Enviado' THEN now() ELSE enviado_en END
      WHERE id = $1`,
    [id, estado, correo, error],
  );
}
