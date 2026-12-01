import { pesos } from '../reglas.js';

/**
 * Plantillas de los correos al cliente (cotizaciones, pagos, créditos y
 * abonos). Cada correo lleva:
 *   · un saludo y lo que pasó, en una frase;
 *   · un recuadro con el estado (verde, ámbar o rojo);
 *   · una tabla con los datos del documento (número, monto, medio…);
 *   · y, en las cotizaciones y sus pagos, la tabla con el detalle completo
 *     (producto o servicio, medida, cantidad, precio unitario y subtotal).
 *
 * El HTML usa tablas y estilos en línea: es lo único que respetan Gmail,
 * Outlook y los clientes de celular. Siempre va también la versión en texto
 * plano. Todo lo que viene de la base se escapa antes de ponerlo en el HTML.
 */

/** Escapa un texto para el HTML. */
export const escapar = (texto) =>
  String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const FUENTE = 'font-family:Arial,Helvetica,sans-serif;';
const TONOS = {
  exito: { fondo: '#ECFDF5', borde: '#10B981', texto: '#065F46' },
  alerta: { fondo: '#FFFBEB', borde: '#F59E0B', texto: '#92400E' },
  error: { fondo: '#FEF2F2', borde: '#EF4444', texto: '#991B1B' },
  info: { fondo: '#EFF6FF', borde: '#3B82F6', texto: '#1E3A8A' },
};

/** "2026-11-30" (o una fecha) → "30/11/2026". */
export function fechaTexto(fecha) {
  if (!fecha) return '';
  const iso = fecha instanceof Date ? fecha.toISOString().slice(0, 10) : String(fecha).slice(0, 10);
  const [a, m, d] = iso.split('-');
  return d && m && a ? `${d}/${m}/${a}` : iso;
}

/** Monto en pesos, o "Por confirmar" si todavía no tiene precio. */
const dinero = (valor) => (valor === null || valor === undefined ? 'Por confirmar' : pesos(valor));

/** Tabla de dos columnas: [['Cotización', 'PED-2026-001'], …] (las vacías no salen). */
function tablaDatos(filas) {
  const visibles = filas.filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!visibles.length) return '';
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #E3E5E9;border-radius:10px;border-collapse:separate;">
${visibles
  .map(
    ([etiqueta, valor], i) => `  <tr>
    <td style="${FUENTE}padding:10px 14px;font-size:13px;color:#6B7280;width:45%;${i ? 'border-top:1px solid #EEF0F3;' : ''}">${escapar(etiqueta)}</td>
    <td style="${FUENTE}padding:10px 14px;font-size:13px;color:#1B2230;font-weight:bold;text-align:right;${i ? 'border-top:1px solid #EEF0F3;' : ''}">${escapar(valor)}</td>
  </tr>`,
  )
  .join('\n')}
</table>`;
}

/** Tabla del detalle de una cotización (líneas de producto y de servicio) con sus totales. */
function tablaDetalle(lineas, totales = []) {
  if (!lineas?.length) return '';
  const th = (texto, alinear = 'left') =>
    `<th style="${FUENTE}padding:9px 10px;font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:#6B7280;text-align:${alinear};background:#F9FAFB;border-bottom:1px solid #E3E5E9;">${texto}</th>`;
  const td = (texto, alinear = 'left', extra = '') =>
    `<td style="${FUENTE}padding:9px 10px;font-size:13px;color:#1B2230;text-align:${alinear};border-bottom:1px solid #EEF0F3;${extra}">${texto}</td>`;
  const filas = lineas
    .map(
      (l) => `<tr>
      ${td(`${escapar(l.descripcion)}<br><span style="font-size:11px;color:#9CA3AF;">${l.tipo === 'servicio' ? 'Servicio' : 'Producto'}</span>`)}
      ${td(escapar(l.medida || '—'))}
      ${td(escapar(l.cantidad), 'center')}
      ${td(escapar(dinero(l.precioUnitario)), 'right')}
      ${td(escapar(l.precioUnitario === null || l.precioUnitario === undefined ? 'Por confirmar' : pesos(l.subtotal)), 'right', 'font-weight:bold;')}
    </tr>`,
    )
    .join('\n');
  const pie = totales
    .filter(([, v]) => v !== null && v !== undefined)
    .map(
      ([etiqueta, valor, fuerte]) => `<tr>
      <td colspan="4" style="${FUENTE}padding:8px 10px;font-size:13px;color:${fuerte ? '#1B2230' : '#6B7280'};text-align:right;${fuerte ? 'font-weight:bold;' : ''}">${escapar(etiqueta)}</td>
      <td style="${FUENTE}padding:8px 10px;font-size:${fuerte ? '15px' : '13px'};color:#1B2230;text-align:right;font-weight:bold;">${escapar(valor)}</td>
    </tr>`,
    )
    .join('\n');
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #E3E5E9;border-radius:10px;border-collapse:separate;overflow:hidden;">
  <tr>${th('Producto / servicio')}${th('Medida')}${th('Cant.', 'center')}${th('Precio unit.', 'right')}${th('Subtotal', 'right')}</tr>
  ${filas}
  ${pie}
</table>`;
}

/** Texto plano de la tabla del detalle. */
function textoDetalle(lineas, totales = []) {
  if (!lineas?.length) return '';
  const filas = lineas.map(
    (l) =>
      `- ${l.descripcion}${l.medida ? ` (${l.medida})` : ''} x${l.cantidad}: ${
        l.precioUnitario === null || l.precioUnitario === undefined ? 'por confirmar' : `${pesos(l.precioUnitario)} c/u = ${pesos(l.subtotal)}`
      }`,
  );
  const pie = totales.filter(([, v]) => v !== null && v !== undefined).map(([e, v]) => `${e}: ${v}`);
  return ['Detalle:', ...filas, ...pie].join('\n');
}

/**
 * Arma el correo. contenido = {
 *   asunto, nombre, titulo, intro, estado: { tono, texto }, datos: [[etiqueta, valor]],
 *   lineas, totales: [[etiqueta, valor, fuerte]], cierre, empresa, enlace
 * } → { asunto, texto, html }
 */
export function correoCliente({ asunto, nombre, titulo, intro, estado, datos = [], lineas, totales, cierre, empresa, enlace }) {
  const nombreEmpresa = empresa?.nombre || 'MiraLlantas';
  const primerNombre = String(nombre ?? '').trim().split(/\s+/)[0] || 'hola';
  const tono = TONOS[estado?.tono] ?? TONOS.info;
  const contacto = [empresa?.telefono, empresa?.whatsapp ? `WhatsApp ${empresa.whatsapp}` : null, empresa?.correo].filter(Boolean).join(' · ');

  const texto = [
    `Hola, ${primerNombre}.`,
    '',
    intro,
    estado?.texto ? `Estado: ${estado.texto}` : null,
    '',
    ...datos.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([e, v]) => `${e}: ${v}`),
    lineas?.length ? '' : null,
    lineas?.length ? textoDetalle(lineas, totales) : null,
    cierre ? '' : null,
    cierre ?? null,
    enlace ? `\nIngresa a tu portal: ${enlace}` : null,
    '',
    `— ${nombreEmpresa}`,
    contacto || null,
  ]
    .filter((l) => l !== null)
    .join('\n');

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapar(asunto)}</title>
</head>
<body style="margin:0;padding:0;background:#F3F4F6;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapar(intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F3F4F6;">
  <tr>
    <td align="center" style="padding:32px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E3E5E9;">
        <tr>
          <td style="background:#12161C;padding:22px 28px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;background:#FBBF24;border-radius:10px;text-align:center;vertical-align:middle;${FUENTE}font-size:15px;font-weight:bold;color:#12161C;">ML</td>
              <td style="padding-left:12px;${FUENTE}font-size:18px;font-weight:bold;color:#FFFFFF;">${escapar(nombreEmpresa)}</td>
            </tr></table>
          </td>
        </tr>
        <tr><td style="height:4px;background:#FBBF24;line-height:4px;font-size:0;">&nbsp;</td></tr>
        <tr>
          <td style="padding:28px 28px 4px;${FUENTE}color:#1B2230;">
            <p style="margin:0 0 4px;font-size:13px;color:#6B7280;">Hola, ${escapar(primerNombre)}</p>
            <p style="margin:0 0 10px;font-size:21px;font-weight:bold;">${escapar(titulo)}</p>
            <p style="margin:0;font-size:15px;line-height:1.6;color:#4B5563;">${escapar(intro)}</p>
          </td>
        </tr>
        ${
          estado?.texto
            ? `<tr><td style="padding:18px 28px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${tono.fondo};border-left:4px solid ${tono.borde};border-radius:8px;">
            <tr><td style="${FUENTE}padding:12px 14px;font-size:14px;font-weight:bold;color:${tono.texto};">${escapar(estado.texto)}</td></tr>
          </table>
        </td></tr>`
            : ''
        }
        ${datos.length ? `<tr><td style="padding:18px 28px 0;">${tablaDatos(datos)}</td></tr>` : ''}
        ${
          lineas?.length
            ? `<tr><td style="padding:22px 28px 0;${FUENTE}">
          <p style="margin:0 0 8px;font-size:14px;font-weight:bold;color:#1B2230;">Detalle</p>
          ${tablaDetalle(lineas, totales)}
        </td></tr>`
            : ''
        }
        ${cierre ? `<tr><td style="padding:20px 28px 0;${FUENTE}font-size:14px;line-height:1.6;color:#4B5563;">${escapar(cierre)}</td></tr>` : ''}
        ${
          enlace
            ? `<tr><td align="center" style="padding:24px 28px 0;">
          <a href="${escapar(enlace)}" style="display:inline-block;background:#FBBF24;color:#12161C;${FUENTE}font-size:14px;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:10px;">Ir a mi portal</a>
        </td></tr>`
            : ''
        }
        <tr><td style="height:28px;line-height:28px;font-size:0;">&nbsp;</td></tr>
        <tr>
          <td style="border-top:1px solid #E3E5E9;padding:18px 28px;${FUENTE}font-size:12px;line-height:1.5;color:#9CA3AF;text-align:center;">
            ${escapar(nombreEmpresa)} · Venta de llantas y reencauche${contacto ? `<br>${escapar(contacto)}` : ''}<br>
            Este es un correo automático, por favor no lo respondas.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  return { asunto, texto, html };
}
