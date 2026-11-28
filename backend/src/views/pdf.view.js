import PDFDocument from 'pdfkit';
import { CUOTA_INICIAL_PORCENTAJE, VIGENCIA_COTIZACION_DIAS } from '../reglas.js';
import { textoDireccion } from '../utils/direcciones.js';

/**
 * Vista de documentos PDF: la cotización formal, el comprobante de venta y
 * el comprobante de abono.
 *
 * Todos usan la misma plantilla (encabezado con el logo y los datos de la
 * empresa, y el mismo pie), así se ven uniformes. Se arman con los datos
 * guardados en la base (nunca con valores que mande el navegador). Los datos
 * de la empresa salen de la tabla `empresa` (Configuración → Empresa): si un
 * dato no está registrado, simplemente no se imprime (no se inventa).
 */

// ---- Formato ---------------------------------------------------------------

const MARGEN = 50;
const COLOR_ACENTO = '#F59E0B';
const COLOR_TEXTO = '#0F172A';
const COLOR_SUAVE = '#64748B';
const COLOR_LINEA = '#E2E8F0';

/** 1500000 → "$ 1.500.000" (pesos colombianos, sin decimales). */
const pesos = (valor) => `$ ${Number(valor || 0).toLocaleString('es-CO')}`;

/** "2026-10-20" → "2026-10-20" (formato estándar; sin pasar por Date: no hay desfase de zona horaria). */
const fechaCorta = (fecha) => {
  if (!fecha) return '—';
  // Formato estándar del sistema: AAAA-MM-DD
  return String(fecha).slice(0, 10);
};

// ---- Logo de la empresa ----------------------------------------------------

/** Logos ya descargados (por dirección): no se piden en cada PDF. */
const logos = new Map();

/**
 * Bytes del logo para PDFKit (que solo lee PNG y JPG), o null si no hay o no
 * se pudo leer (el PDF sale igual, sin logo). Acepta una data URL o una
 * dirección https; a las de Cloudinary se les pide la versión PNG.
 */
export async function cargarLogo(url) {
  if (!url) return null;
  if (logos.has(url)) return logos.get(url);
  let bytes = null;
  try {
    const dataUrl = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(url);
    if (dataUrl) {
      bytes = Buffer.from(dataUrl[2], 'base64');
    } else if (/^https:\/\//i.test(url)) {
      const png = url.includes('res.cloudinary.com') ? url.replace(/\.(webp|jpe?g|gif|avif)(\?.*)?$/i, '.png') : url;
      const respuesta = await fetch(png, { signal: AbortSignal.timeout(5000) });
      if (respuesta.ok) bytes = Buffer.from(await respuesta.arrayBuffer());
    }
    // Solo PNG (89 50 4E 47) o JPG (FF D8): lo demás PDFKit no lo dibuja
    const valido = bytes && ((bytes[0] === 0x89 && bytes[1] === 0x50) || (bytes[0] === 0xff && bytes[1] === 0xd8));
    if (!valido) bytes = null;
  } catch {
    bytes = null;
  }
  if (logos.size > 20) logos.clear();
  logos.set(url, bytes);
  return bytes;
}

// ---- Datos de la empresa (los mismos en todos los documentos) --------------

/** Líneas de la empresa bajo su nombre: solo las que están registradas. */
export function lineasEmpresa(empresa) {
  if (!empresa) return [];
  const ubicacion = [empresa.municipio ?? empresa.ciudad, empresa.departamento].filter(Boolean).join(', ');
  return [
    empresa.razonSocial && empresa.razonSocial !== empresa.nombre ? empresa.razonSocial : null,
    empresa.nit ? `NIT ${empresa.nit}` : null,
    [empresa.direccion, ubicacion].filter(Boolean).join(' · ') || null,
    [empresa.telefono ? `Tel. ${empresa.telefono}` : null, empresa.whatsapp ? `WhatsApp ${empresa.whatsapp}` : null]
      .filter(Boolean)
      .join(' · ') || null,
    empresa.correo || null,
    empresa.infoAdicional || null,
  ].filter(Boolean);
}

// ---- Piezas comunes --------------------------------------------------------

/** Encabezado: logo y datos de la empresa a la izquierda, el documento a la derecha. */
function encabezado(doc, empresa, { titulo, numero, filas, logo }) {
  const ancho = doc.page.width - MARGEN * 2;
  const y = MARGEN;
  let xEmpresa = MARGEN;
  let anchoEmpresa = ancho * 0.55;
  let finLogo = y;
  if (logo) {
    try {
      doc.image(logo, MARGEN, y, { fit: [64, 64] });
      xEmpresa = MARGEN + 74;
      anchoEmpresa -= 74;
      finLogo = y + 64;
    } catch {
      // Imagen dañada: el documento sale sin logo
    }
  }

  doc.fillColor(COLOR_TEXTO).font('Helvetica-Bold').fontSize(18).text(empresa?.nombre ?? 'MiraLlantas', xEmpresa, y, {
    width: anchoEmpresa,
  });
  doc.font('Helvetica').fontSize(8.5).fillColor(COLOR_SUAVE);
  for (const linea of lineasEmpresa(empresa)) doc.text(linea, xEmpresa, doc.y, { width: anchoEmpresa });
  const finEmpresa = Math.max(doc.y, finLogo);

  // Recuadro del documento
  const xDoc = MARGEN + ancho * 0.58;
  const anchoDoc = ancho * 0.42;
  doc.font('Helvetica-Bold').fontSize(14).fillColor(COLOR_ACENTO).text(titulo, xDoc, y, { width: anchoDoc, align: 'right' });
  doc.fontSize(11).fillColor(COLOR_TEXTO).text(numero, xDoc, doc.y, { width: anchoDoc, align: 'right' });
  // Cada dato en su fila: la etiqueta a la izquierda y el valor a la derecha
  for (const [etiqueta, valor] of filas) {
    const yFila = doc.y + 3;
    doc.font('Helvetica').fontSize(9).fillColor(COLOR_SUAVE).text(etiqueta, xDoc, yFila, { width: anchoDoc * 0.5 });
    doc.font('Helvetica-Bold').fillColor(COLOR_TEXTO).text(valor, xDoc + anchoDoc * 0.5, yFila, {
      width: anchoDoc * 0.5,
      align: 'right',
    });
  }

  const fin = Math.max(finEmpresa, doc.y) + 12;
  doc.moveTo(MARGEN, fin).lineTo(MARGEN + ancho, fin).lineWidth(2).strokeColor(COLOR_ACENTO).stroke();
  doc.y = fin + 14;
}

/** Recuadro con los datos del cliente. */
function datosCliente(doc, cliente) {
  const ancho = doc.page.width - MARGEN * 2;
  const y = doc.y;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLOR_SUAVE).text('CLIENTE', MARGEN, y);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(COLOR_TEXTO).text(cliente?.nombre ?? '—', MARGEN, doc.y + 2, {
    width: ancho,
  });
  doc.font('Helvetica').fontSize(9).fillColor(COLOR_SUAVE);
  const direccion = textoDireccion({
    direccion: cliente?.direccion,
    barrio: cliente?.barrio,
    municipio: cliente?.municipio,
    detalle: cliente?.direccionDetalle,
  });
  const lineas = [
    cliente?.numeroDocumento ? `${cliente.tipoDocumento} ${cliente.numeroDocumento}` : null,
    direccion ? `Dirección: ${direccion}` : null,
    [cliente?.telefono, cliente?.correo].filter(Boolean).join(' · ') || null,
  ].filter(Boolean);
  for (const linea of lineas) doc.text(linea, { width: ancho });
  doc.y += 14;
}

const COLUMNAS = [
  { titulo: 'Código', ancho: 0.13, clave: 'codigo' },
  { titulo: 'Descripción', ancho: 0.33, clave: 'descripcion' },
  { titulo: 'Medida', ancho: 0.13, clave: 'medida' },
  { titulo: 'Cant.', ancho: 0.07, clave: 'cantidad', alinear: 'right' },
  { titulo: 'Precio unit.', ancho: 0.16, clave: 'unitario', alinear: 'right' },
  { titulo: 'Subtotal', ancho: 0.18, clave: 'subtotal', alinear: 'right' },
];

/** Fila de títulos de la tabla. */
function tituloTabla(doc) {
  const ancho = doc.page.width - MARGEN * 2;
  const y = doc.y;
  doc.rect(MARGEN, y, ancho, 20).fill('#F8FAFC');
  let x = MARGEN + 6;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLOR_SUAVE);
  for (const c of COLUMNAS) {
    const w = ancho * c.ancho - 8;
    doc.text(c.titulo.toUpperCase(), x, y + 6, { width: w, align: c.alinear ?? 'left' });
    x += ancho * c.ancho;
  }
  doc.y = y + 24;
}

/** Tabla de líneas; pasa a otra página si no cabe (repitiendo los títulos). */
function tabla(doc, filas) {
  const ancho = doc.page.width - MARGEN * 2;
  tituloTabla(doc);
  for (const fila of filas) {
    doc.font('Helvetica').fontSize(9);
    const alto = Math.max(
      ...COLUMNAS.map((c) => doc.heightOfString(String(fila[c.clave] ?? ''), { width: ancho * c.ancho - 8 })),
    );
    if (doc.y + alto + 10 > doc.page.height - MARGEN - 60) {
      doc.addPage();
      tituloTabla(doc);
    }
    const y = doc.y;
    let x = MARGEN + 6;
    for (const c of COLUMNAS) {
      const w = ancho * c.ancho - 8;
      doc.fillColor(c.clave === 'descripcion' ? COLOR_TEXTO : COLOR_SUAVE)
        .font(c.clave === 'subtotal' ? 'Helvetica-Bold' : 'Helvetica')
        .text(String(fila[c.clave] ?? ''), x, y, { width: w, align: c.alinear ?? 'left' });
      if (fila.nota && c.clave === 'descripcion') {
        doc.fontSize(7.5).fillColor(COLOR_ACENTO).text(fila.nota, x, doc.y, { width: w });
        doc.fontSize(9);
      }
      x += ancho * c.ancho;
    }
    const fin = Math.max(y + alto, doc.y) + 6;
    doc.moveTo(MARGEN, fin).lineTo(MARGEN + ancho, fin).lineWidth(0.5).strokeColor(COLOR_LINEA).stroke();
    doc.y = fin + 6;
  }
  if (filas.length === 0) {
    doc.font('Helvetica').fontSize(9).fillColor(COLOR_SUAVE).text('Sin líneas de detalle registradas.', MARGEN + 6);
    doc.y += 8;
  }
}

/** Totales alineados a la derecha; el último va destacado. */
function totales(doc, filas) {
  const ancho = doc.page.width - MARGEN * 2;
  const x = MARGEN + ancho * 0.5;
  const w = ancho * 0.5;
  if (doc.y + filas.length * 18 + 20 > doc.page.height - MARGEN - 60) doc.addPage();
  doc.y += 4;
  filas.forEach(([etiqueta, valor], i) => {
    const ultimo = i === filas.length - 1;
    const y = doc.y;
    if (ultimo) doc.rect(x, y - 4, w, 24).fill('#FEF3C7');
    doc.font(ultimo ? 'Helvetica-Bold' : 'Helvetica').fontSize(ultimo ? 12 : 9.5).fillColor(ultimo ? COLOR_TEXTO : COLOR_SUAVE);
    doc.text(etiqueta, x + 8, y + (ultimo ? 2 : 0), { width: w * 0.55 });
    doc.font('Helvetica-Bold').fillColor(COLOR_TEXTO).text(valor, x + w * 0.45, y + (ultimo ? 2 : 0), {
      width: w * 0.55 - 8,
      align: 'right',
    });
    doc.y = y + (ultimo ? 26 : 17);
  });
}

/** Bloque de texto (condiciones, observaciones). */
function nota(doc, titulo, lineas) {
  const ancho = doc.page.width - MARGEN * 2;
  if (doc.y + 30 + lineas.length * 14 > doc.page.height - MARGEN - 40) doc.addPage();
  doc.y += 8;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(COLOR_TEXTO).text(titulo, MARGEN, doc.y, { width: ancho });
  doc.font('Helvetica').fontSize(8.5).fillColor(COLOR_SUAVE);
  for (const linea of lineas) doc.text(`• ${linea}`, MARGEN, doc.y + 2, { width: ancho });
}

/** Pie de todas las páginas: contacto de la empresa, aviso y numeración. */
function pie(doc, texto, empresa) {
  const rango = doc.bufferedPageRange();
  const contacto = [empresa?.nombre, empresa?.telefono, empresa?.whatsapp ? `WhatsApp ${empresa.whatsapp}` : null, empresa?.correo]
    .filter(Boolean)
    .join(' · ');
  for (let i = 0; i < rango.count; i += 1) {
    doc.switchToPage(rango.start + i);
    // El pie va dentro del margen inferior: sin esto PDFKit abriría otra página
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGEN + 4;
    const ancho = doc.page.width - MARGEN * 2;
    doc.moveTo(MARGEN, y - 4).lineTo(MARGEN + ancho, y - 4).lineWidth(0.5).strokeColor(COLOR_LINEA).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(COLOR_SUAVE);
    if (contacto) doc.text(contacto, MARGEN, y, { width: ancho, align: 'center', lineBreak: false });
    doc.text(`${texto} · Página ${i + 1} de ${rango.count}`, MARGEN, y + 10, {
      width: ancho,
      align: 'center',
      lineBreak: false,
    });
  }
}

/** Documento carta vacío con el título del archivo. */
function documentoCarta(nombreArchivo) {
  return new PDFDocument({ size: 'LETTER', margin: MARGEN, bufferPages: true, info: { Title: nombreArchivo } });
}

/** Envía un documento como descarga (se va escribiendo mientras se arma). */
function descargar(res, doc, nombreArchivo) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}.pdf"`);
  doc.pipe(res);
}

/** Junta los bytes de un documento (para adjuntarlo a un correo). */
function aBuffer(doc) {
  return new Promise((resolver, rechazar) => {
    const partes = [];
    doc.on('data', (p) => partes.push(p));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
  });
}

/** Filas de la tabla a partir de las líneas guardadas. */
function filasDeLineas(lineas, { enVenta = false } = {}) {
  return lineas.map((l) => {
    const esServicio = l.tipo === 'servicio';
    const precio = esServicio ? l.precioServicio : l.precioUnitario;
    return {
      codigo: l.codigoProducto ?? (esServicio ? 'Servicio' : ''),
      descripcion: l.descripcion,
      nota: esServicio ? 'Reencauche: se paga aparte' : null,
      // En la venta solo cuentan las llantas: el servicio tiene su propio pago
      medida: l.medida ?? '',
      cantidad: l.cantidad,
      unitario: esServicio ? '' : pesos(precio),
      subtotal: esServicio ? (enVenta ? 'Aparte' : precio ? pesos(precio) : 'Por definir') : pesos(l.subtotal),
    };
  });
}

// ---- Documentos ------------------------------------------------------------

/**
 * Cotización formal en PDF: empresa, cliente, llantas con sus precios
 * confirmados, total y vigencia (la que guardó la base al emitirla).
 */
export async function enviarPdfCotizacion(res, { empresa, cotizacion, cliente, lineas }) {
  const nombre = `Cotizacion-${cotizacion.numero}`;
  const logo = await cargarLogo(empresa?.logoUrl);
  const doc = documentoCarta(nombre);
  descargar(res, doc, nombre);
  const filasDoc = [
    ['Fecha de emisión', fechaCorta(cotizacion.emitidaEn)],
    ['Válida hasta', fechaCorta(cotizacion.venceEn)],
  ];
  if (cotizacion.metodoPago) filasDoc.push(['Pago', cotizacion.metodoPago === 'Crédito' ? `Crédito a ${cotizacion.plazoDias} días` : 'Contado']);
  encabezado(doc, empresa, { titulo: 'COTIZACIÓN', numero: cotizacion.numero, filas: filasDoc, logo });
  datosCliente(doc, cliente);
  tabla(doc, filasDeLineas(lineas));

  const servicios = lineas.filter((l) => l.tipo === 'servicio').reduce((s, l) => s + (l.precioServicio ?? 0), 0);
  const filasTotales = [['Subtotal llantas', pesos(cotizacion.subtotal)]];
  if (cotizacion.interes > 0) {
    const tasa = cotizacion.interesPorcentaje != null ? ` · ${Number(cotizacion.interesPorcentaje).toLocaleString('es-CO')} %` : '';
    filasTotales.push([`Interés del crédito (${cotizacion.plazoDias} días${tasa})`, pesos(cotizacion.interes)]);
  }
  if (servicios > 0) filasTotales.push(['Servicios de reencauche (aparte)', pesos(servicios)]);
  filasTotales.push([servicios > 0 ? 'VALOR TOTAL' : 'TOTAL', pesos(cotizacion.total + servicios)]);
  totales(doc, filasTotales);

  const condiciones = [
    `Vigencia: ${VIGENCIA_COTIZACION_DIAS} días calendario desde la emisión (hasta el ${fechaCorta(cotizacion.venceEn)}). Después de esa fecha los precios deben confirmarse de nuevo.`,
    'Precios en pesos colombianos (COP), confirmados con nuestros proveedores al emitir la cotización.',
    `A crédito se paga una cuota inicial de al menos el ${CUOTA_INICIAL_PORCENTAJE} % del total; el saldo se financia con el interés del plazo elegido.`,
  ];
  if (servicios > 0) condiciones.push('Los servicios de reencauche se facturan y pagan aparte de las llantas.');
  const despacho = textoDireccion({
    direccion: cotizacion.direccionEntrega,
    barrio: cotizacion.barrioEntrega,
    municipio: cotizacion.municipioEntrega,
    detalle: cotizacion.detalleEntrega,
  });
  if (cotizacion.modoEntrega === 'Recoge') condiciones.push('El cliente recoge el pedido en nuestro local.');
  else if (despacho) {
    condiciones.push(`Despacho a: ${despacho}.`);
    if (cotizacion.entregaGratis === true) condiciones.push('Entrega gratis: el municipio de destino está dentro de nuestra cobertura.');
    if (cotizacion.entregaGratis === false) condiciones.push('El municipio de destino está fuera de la cobertura gratuita: el flete corre por cuenta del cliente.');
  }
  nota(doc, 'Condiciones comerciales', condiciones);

  pie(doc, 'Documento generado por MiraLlantas. No es una factura electrónica', empresa);
  doc.end();
}

/** Arma el comprobante de una venta en `doc` (el que se descarga y el que se envía por correo). */
function armarPdfVenta(doc, { empresa, venta, cliente, lineas, logo }) {
  const filasDoc = [
    ['Fecha', fechaCorta(venta.fecha)],
    ['Pago', venta.metodoPago === 'Crédito' ? 'Crédito' : 'Contado'],
  ];
  if (venta.cotizacion) filasDoc.push(['Cotización', venta.cotizacion]);
  encabezado(doc, empresa, { titulo: 'COMPROBANTE DE VENTA', numero: venta.numero, filas: filasDoc, logo });
  datosCliente(doc, cliente);
  tabla(doc, filasDeLineas(lineas, { enVenta: true }));

  const filasTotales = [];
  if (venta.interes > 0) {
    filasTotales.push(['Valor de los productos', pesos(venta.total - venta.interes)]);
    const tasa = venta.interesPorcentaje != null ? ` (${Number(venta.interesPorcentaje).toLocaleString('es-CO')} %)` : '';
    filasTotales.push([`Interés del crédito${tasa}`, pesos(venta.interes)]);
  }
  if (venta.metodoPago === 'Crédito') {
    filasTotales.push(['Cuota inicial pagada', pesos(venta.cuotaInicial)]);
    filasTotales.push(['Saldo financiado', pesos(venta.total - venta.cuotaInicial)]);
  }
  // Mismo valor de siempre (venta.total); solo cambia el nombre de la fila
  filasTotales.push(['SUBTOTAL', pesos(venta.total)]);
  totales(doc, filasTotales);

  const observaciones = [`Estado de la venta: ${venta.estado}. Entrega: ${venta.estadoEntrega}.`];
  if (venta.estado === 'Anulada') {
    observaciones.unshift(
      `ESTA VENTA FUE ANULADA${venta.anuladaEn ? ` el ${fechaCorta(venta.anuladaEn instanceof Date ? venta.anuladaEn.toISOString() : venta.anuladaEn)}` : ''}: el comprobante no tiene validez.`,
    );
    if (venta.motivoAnulacion) observaciones.splice(1, 0, `Motivo de la anulación: ${venta.motivoAnulacion}`);
  }
  observaciones.push('Comprobante interno de la venta. No reemplaza la factura electrónica.');
  nota(doc, 'Observaciones', observaciones);

  pie(doc, 'Documento generado por MiraLlantas', empresa);
  doc.end();
}

/** Comprobante de una venta registrada (no es factura electrónica), como descarga. */
export async function enviarPdfVenta(res, datos) {
  const nombre = `Comprobante-${datos.venta.numero}`;
  const logo = await cargarLogo(datos.empresa?.logoUrl);
  const doc = documentoCarta(nombre);
  descargar(res, doc, nombre);
  armarPdfVenta(doc, { ...datos, logo });
}

/** El mismo comprobante, en bytes (para adjuntarlo al correo del cliente). */
export async function pdfVentaEnBytes(datos) {
  const logo = await cargarLogo(datos.empresa?.logoUrl);
  const doc = documentoCarta(`Comprobante-${datos.venta.numero}`);
  const bytes = aBuffer(doc);
  armarPdfVenta(doc, { ...datos, logo });
  return bytes;
}

// ---- Comprobante de abono (tirilla) ---------------------------------------------

/** Ancho de una tirilla de 80 mm, en puntos (1 mm = 2,8346 pt). */
const ANCHO_TIRILLA = 227;
const MARGEN_TIRILLA = 12;

/**
 * Comprobante de un abono confirmado, en formato tirilla (80 mm de ancho,
 * como un recibo de caja). Solo con los datos guardados del abono.
 */
export async function enviarPdfAbono(res, { empresa, abono }) {
  const nombre = `Abono-${abono.numero}`;
  const logo = await cargarLogo(empresa?.logoUrl);
  const doc = new PDFDocument({
    size: [ANCHO_TIRILLA, 560],
    margin: MARGEN_TIRILLA,
    info: { Title: nombre },
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}.pdf"`);
  doc.pipe(res);

  const ancho = ANCHO_TIRILLA - MARGEN_TIRILLA * 2;
  const x = MARGEN_TIRILLA;
  const centro = (texto, { tam = 8, negrita = false, color = COLOR_TEXTO } = {}) =>
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam).fillColor(color).text(texto, x, doc.y, { width: ancho, align: 'center' });
  const separador = (guion = '-') => {
    doc.moveDown(0.3);
    centro(guion.repeat(46), { tam: 7, color: COLOR_SUAVE });
    doc.moveDown(0.3);
  };
  const fila = (etiqueta, valor, { negrita = false, tam = 8 } = {}) => {
    const y = doc.y;
    doc.font('Helvetica').fontSize(tam).fillColor(COLOR_SUAVE).text(etiqueta, x, y, { width: ancho * 0.42 });
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam).fillColor(COLOR_TEXTO)
      .text(valor, x + ancho * 0.42, y, { width: ancho * 0.58, align: 'right' });
    doc.moveDown(0.2);
  };

  // Empresa: la misma información que en los demás documentos (lo que no
  // está registrado no se imprime)
  if (logo) {
    try {
      doc.image(logo, (ANCHO_TIRILLA - 48) / 2, doc.y, { fit: [48, 48] });
      doc.y += 52;
    } catch {
      // Imagen dañada: sale sin logo
    }
  }
  centro((empresa?.nombre ?? 'MiraLlantas').toUpperCase(), { tam: 12, negrita: true });
  for (const linea of lineasEmpresa(empresa)) centro(linea, { tam: 7, color: COLOR_SUAVE });

  separador('=');
  centro('COMPROBANTE DE ABONO', { tam: 10, negrita: true, color: COLOR_ACENTO });
  doc.moveDown(0.4);
  fila('Documento', abono.numero, { negrita: true });
  fila('Fecha', String(abono.fecha).slice(0, 10));
  fila('Cliente', abono.cliente ?? '—');
  if (abono.numeroDocumento) fila('Documento cliente', `${abono.tipoDocumento ?? ''} ${abono.numeroDocumento}`.trim());
  fila('Crédito', abono.credito);
  if (abono.factura) fila('Factura', abono.factura);
  if (abono.medioPago === 'Mixto') {
    fila('Método de pago', 'Efectivo + transferencia');
    fila('  En efectivo', pesos(abono.montoEfectivo));
    fila('  Por transferencia', pesos(abono.montoTransferencia));
  } else {
    fila('Método de pago', abono.medioPago);
  }

  separador();
  fila('MONTO ABONADO', pesos(abono.monto), { negrita: true, tam: 10 });
  if (abono.saldoCredito !== undefined && abono.saldoCredito !== null) fila('Saldo del crédito', pesos(abono.saldoCredito));
  separador('=');

  centro('Abono validado por MiraLlantas.', { tam: 7, color: COLOR_SUAVE });
  centro('Comprobante interno. No es factura electrónica.', { tam: 6, color: COLOR_SUAVE });
  doc.end();
}
