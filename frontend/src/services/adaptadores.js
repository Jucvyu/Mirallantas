// =========================================================================
// Adaptadores entre la API y las pantallas.
//
// La API y las pantallas hablan casi igual, pero no del todo:
//
//   API                         Pantalla
//   activo: true             →  estado: 'Activo'
//   total: 1968000           →  total: '$ 1.968.000'
//   numero: 'PED-2024-001'   →  id: 'PED-2024-001'  (lo que se muestra)
//   categoriaId: 3           ←  categoria: 'Turismo' (lo que se elige)
//
// Las funciones "desdeApi" convierten lo que llega del servidor al
// formato de la pantalla, y las "haciaApi" convierten lo que el usuario
// llenó en un formulario al cuerpo que espera el servidor. Tenerlas aquí
// evita repetir estas conversiones en cada página.
// =========================================================================

import { formatCOP, formatCOPoGuion, parseCOP, vacioANull, fechaISO } from '../utils/formato';

// ---- Ayudantes comunes ----------------------------------------------------

/** true → 'Activo', false → 'Inactivo' */
export const estadoActivo = (activo) => (activo ? 'Activo' : 'Inactivo');

/** 'Inactivo' → false; cualquier otra cosa (incluido vacío al crear) → true */
export const activoDesdeEstado = (estado) => estado !== 'Inactivo';

/** Id de un registro de catálogo a partir del nombre elegido en un select. */
export function idPorNombre(lista, nombre, campo = 'nombre') {
  return lista.find((item) => item[campo] === nombre)?.id ?? null;
}

/** ¿Es una imagen que el navegador puede mostrar? (subida o con URL) */
const esImagen = (url) => typeof url === 'string' && /^(data:image\/|https?:\/\/)/.test(url);

/**
 * Para no reenviar fotos pesadas que no cambiaron: devuelve la imagen
 * nueva, null si se quitó, o undefined si sigue igual (la API la ignora).
 */
export function imagenCambiada(nueva, anterior) {
  const actual = nueva || null;
  return actual === (anterior || null) ? undefined : actual;
}

/** Fila de catálogo con interruptor Activo/Inactivo. */
export const conEstado = (fila) => ({ ...fila, estado: estadoActivo(fila.activo) });

// ---- Contactos ------------------------------------------------------------

export const clienteDesdeApi = conEstado;

export const clienteHaciaApi = (v) => ({
  tipoDocumento: v.tipoDocumento,
  numeroDocumento: String(v.numeroDocumento ?? '').trim(),
  nombreCompleto: v.nombreCompleto,
  telefono: vacioANull(v.telefono),
  correo: vacioANull(v.correo),
  direccion: vacioANull(v.direccion),
  activo: activoDesdeEstado(v.estado),
});

/** Proveedores y terceros (reencauchadoras) comparten los mismos campos. */
export const empresaExternaDesdeApi = conEstado;

export const empresaExternaHaciaApi = (v) => ({
  tipoDocumento: v.tipoDocumento,
  numeroDocumento: String(v.numeroDocumento ?? '').trim(),
  nombreRazonSocial: v.nombreRazonSocial,
  contacto: vacioANull(v.contacto),
  telefono: vacioANull(v.telefono),
  correo: vacioANull(v.correo),
  direccion: vacioANull(v.direccion),
  activo: activoDesdeEstado(v.estado),
});

// ---- Catálogo ---------------------------------------------------------------

export const categoriaHaciaApi = (v) => ({
  nombre: v.nombre,
  descripcion: vacioANull(v.descripcion),
  color: v.color || '#FBBF24',
  activo: activoDesdeEstado(v.estado),
  // Datos del producto que no aplican a la categoría (claves de la API)
  ...(v.camposOcultosClaves ? { camposOcultos: v.camposOcultosClaves } : {}),
});

export const marcaHaciaApi = (v) => ({ nombre: v.nombre, activo: activoDesdeEstado(v.estado) });

export const productoDesdeApi = (f) => ({
  ...f,
  estado: estadoActivo(f.activo),
  // Llanta reencauchada: su precio fijo, como lo muestra un campo de dinero
  precioVenta: f.precioVenta ? Number(f.precioVenta).toLocaleString('es-CO') : '',
  precioVentaValor: f.precioVenta ?? null,
  tipoVehiculo: f.tipoVehiculo ?? '',
  // Solo cuenta como foto una imagen real (subida o con URL)
  foto: esImagen(f.foto) ? f.foto : '',
  imagenes: esImagen(f.foto) ? [f.foto] : [],
});

// ---- Modelos de llanta y referencias (medidas) ------------------------------
//
// Un modelo es la llanta (marca, nombre, ficha técnica y foto); cada
// referencia es una medida que se vende (un producto con su código ML-…).

/** true → 'Sí', false → 'No', sin dato → '' (para los selects de la ficha). */
export const siNoDesdeApi = (valor) => (valor === true ? 'Sí' : valor === false ? 'No' : '');
/** 'Sí' → true, 'No' → false, vacío → null */
export const siNoHaciaApi = (valor) => (valor === 'Sí' ? true : valor === 'No' ? false : null);

/** Número escrito a mano (acepta coma decimal) → número o null. */
export const numeroONull = (valor) => {
  const texto = String(valor ?? '').trim().replace(',', '.');
  return texto === '' ? null : Number(texto);
};

/** Texto de un número para un campo del formulario (16.5 → '16.5', null → ''). */
const numeroATexto = (valor) => (valor === null || valor === undefined ? '' : String(valor));

/** Referencia (medida) de un modelo: un producto con sus datos propios. */
export const referenciaDesdeApi = (f) => ({
  ...productoDesdeApi(f),
  posicion: f.posicion ?? '',
  indiceCarga: f.indiceCarga ?? '',
  lonas: numeroATexto(f.lonas),
  profundidadLabrado: numeroATexto(f.profundidadLabrado),
  pesoKg: numeroATexto(f.pesoKg),
  codigoFabricante: f.codigoFabricante ?? '',
  // Valores numéricos tal como llegan (para mostrarlos)
  lonasValor: f.lonas ?? null,
  profundidadValor: f.profundidadLabrado ?? null,
  pesoValor: f.pesoKg ?? null,
});

/**
 * Fila de la tabla de medidas del panel → cuerpo de la API. Las que ya
 * existen llevan su `id`; las nuevas no.
 */
export const medidaTablaHaciaApi = (f) => ({
  ...(f.id ? { id: f.id } : {}),
  medidas: String(f.medidas ?? '').replace(/\s+/g, '').toUpperCase(),
  posicion: vacioANull(f.posicion),
  indiceCarga: vacioANull(f.indiceCarga),
  lonas: numeroONull(f.lonas),
  profundidadLabrado: numeroONull(f.profundidadLabrado),
  pesoKg: numeroONull(f.pesoKg),
  codigoFabricante: vacioANull(f.codigoFabricante),
  activo: f.activo !== false,
});

/** Formulario de una medida → cuerpo de la API. `fila` solo existe al editar. */
export const referenciaHaciaApi = (v, fila) => ({
  ...(fila ? { activo: activoDesdeEstado(v.estado) } : {}),
  medidas: v.medidas,
  posicion: vacioANull(v.posicion),
  indiceCarga: vacioANull(v.indiceCarga),
  lonas: numeroONull(v.lonas),
  profundidadLabrado: numeroONull(v.profundidadLabrado),
  pesoKg: numeroONull(v.pesoKg),
  codigoFabricante: vacioANull(v.codigoFabricante),
});

export const modeloDesdeApi = (f) => ({
  ...f,
  estado: estadoActivo(f.activo),
  tipoVehiculo: f.tipoVehiculo ?? '',
  descripcion: f.descripcion ?? '',
  uso: f.uso ?? '',
  posiciones: f.posiciones ?? '',
  labrado: f.labrado ?? '',
  construccion: f.construccion ?? '',
  sinCamara: siNoDesdeApi(f.sinCamara),
  recauchable: siNoDesdeApi(f.recauchable),
  garantiaMeses: numeroATexto(f.garantiaMeses),
  paisOrigen: f.paisOrigen ?? '',
  fuenteFicha: f.fuenteFicha ?? '',
  fichaPdf: f.fichaPdf ?? '',
  foto: esImagen(f.foto) ? f.foto : '',
  imagenes: esImagen(f.foto) ? [f.foto] : [],
  // El listado trae solo el conteo (totalReferencias); el detalle, las medidas
  referencias: Array.isArray(f.referencias) ? f.referencias.map(referenciaDesdeApi) : [],
});

/**
 * Formulario del modelo → cuerpo de la API. Al crear puede llevar la primera
 * medida (`medidas` y sus datos); al editar viaja el estado.
 */
export function modeloHaciaApi(v, fila, { categorias = [], marcas = [], tipos = [] } = {}) {
  const primeraMedida = !fila && String(v.medidas ?? '').trim() ? [referenciaHaciaApi(v, null)] : undefined;
  return {
    ...(fila ? { activo: activoDesdeEstado(v.estado) } : {}),
    nombre: v.nombre,
    descripcion: vacioANull(v.descripcion),
    categoriaId: idPorNombre(categorias, v.categoria),
    marcaId: idPorNombre(marcas, v.marca),
    tipoVehiculoId: idPorNombre(tipos, v.tipoVehiculo),
    uso: vacioANull(v.uso),
    labrado: vacioANull(v.labrado),
    construccion: vacioANull(v.construccion),
    sinCamara: siNoHaciaApi(v.sinCamara),
    garantiaMeses: numeroONull(v.garantiaMeses),
    paisOrigen: vacioANull(v.paisOrigen),
    recauchable: siNoHaciaApi(v.recauchable),
    fuenteFicha: vacioANull(v.fuenteFicha),
    // El PDF solo se envía si cambió (pesa)
    fichaPdf: imagenCambiada(v.fichaPdf, fila?.fichaPdf),
    // La foto solo se envía si cambió (las imágenes pesan)
    foto: imagenCambiada(v.foto, fila?.foto),
    ...(primeraMedida ? { referencias: primeraMedida } : {}),
  };
}

// ---- Seguridad --------------------------------------------------------------

/** Los permisos viajan como lista; el formulario los maneja como "A, B, C". */
/**
 * Rol: los módulos (`permisos`) y, en cada uno, las acciones negadas
 * (nivel 3). En el formulario van juntos en `accesos`:
 * { Clientes: { ver: true, denegadas: ['eliminar'] } }.
 */
export const rolDesdeApi = (f) => ({
  ...f,
  estado: estadoActivo(f.activo),
  permisos: f.permisos.join(', '),
  accesos: Object.fromEntries(f.permisos.map((modulo) => [modulo, { ver: true, denegadas: f.denegadas?.[modulo] ?? [] }])),
});

export const rolHaciaApi = (v) => {
  const marcados = Object.entries(v.accesos ?? {}).filter(([, a]) => a.ver);
  return {
    nombre: v.nombre,
    descripcion: vacioANull(v.descripcion),
    permisos: marcados.map(([modulo]) => modulo),
    denegadas: Object.fromEntries(marcados.map(([modulo, a]) => [modulo, a.denegadas ?? []])),
    activo: activoDesdeEstado(v.estado),
  };
};

export const usuarioDesdeApi = conEstado;

// ---- Documentos ---------------------------------------------------------------

/**
 * Línea de detalle (cotización o venta). Si es un servicio con solicitud
 * de reencauche, trae también el estado de esa solicitud.
 */
export const lineaDesdeApi = (l) => ({
  // Llanta reencauchada: precio fijo, sin proveedor
  reencauchada: Boolean(l.reencauchada),
  lineaId: l.id,
  tipo: l.tipo,
  productoId: l.productoId ?? null,
  servicioId: l.servicioId ?? null,
  nombre: l.descripcion,
  codigo: l.codigoProducto ?? '',
  medida: l.medida ?? '',
  cantidad: l.cantidad,
  unitario: formatCOPoGuion(l.precioUnitario),
  subtotal: formatCOPoGuion(l.subtotal),
  precioUnitarioValor: l.precioUnitario ?? null,
  // Datos internos (solo llegan al personal): confirmación con el proveedor
  proveedorLineaId: l.proveedorLineaId ?? null,
  proveedorLinea: l.proveedorLinea ?? '',
  costoProveedor: l.costoProveedor ?? null,
  // Reparto por proveedor cuando la llanta se compra a varios
  proveedoresLinea: l.proveedoresLinea ?? [],
  costoConfirmadoEn: l.costoConfirmadoEn ?? null,
  precioSugerido: l.precioSugerido ?? null,
  ultimoCosto: l.ultimoCosto ?? null,
  solicitud: l.solicitudServicio ?? '',
  estadoEvidencia: l.estadoEvidencia ?? '',
  foto: l.foto ?? '',
  // Datos de la solicitud de reencauche, para el portal
  solicitudDatos: l.solicitudServicio
    ? {
        id: l.solicitudServicio,
        servicio: l.servicio ?? l.descripcion,
        tercero: l.tercero ?? '',
        estado: l.estadoServicio,
        estadoEvidencia: l.estadoEvidencia,
        garantia: l.garantia ? 'Sí' : 'No',
        tiempoEstimado: l.tiempoEstimado ?? '',
        fecha: l.fechaServicio,
        medidas: l.medidasServicio ?? l.medida ?? '',
        cantidad: l.cantidadServicio ?? l.cantidad,
        descripcion: l.descripcionCarcasa ?? '',
        fotos: l.fotos?.length ? l.fotos : l.foto ? [l.foto] : [],
        observacionRevision: l.observacionRevision ?? '',
        motivoCancelacion: l.motivoCancelacionServicio ?? '',
        // Pago del servicio (se cobra aparte de la cotización)
        precio: l.precioServicio ?? null,
        precioTexto: l.precioServicio ? formatCOP(l.precioServicio) : 'Por definir',
        pagoEstado: l.pagoEstado ?? 'Sin precio',
        pagoMedio: l.pagoMedio ?? '',
        pagoComprobante: esImagen(l.pagoComprobante) ? l.pagoComprobante : '',
        pagoFecha: l.pagoFecha ?? '',
        pagoMotivo: l.pagoMotivo ?? '',
      }
    : null,
});

export const cotizacionDesdeApi = (f) => ({
  ...f,
  id: f.numero,
  subtotal: formatCOP(f.subtotal),
  interes: formatCOP(f.interes),
  // Valor de la cotización: productos (más interés) y los servicios de
  // reencauche con el precio que les asignó el asesor
  total: formatCOP(f.total + (f.totalServicios ?? 0)),
  totalProductos: formatCOP(f.total),
  totalServicios: formatCOP(f.totalServicios ?? 0),
  // Solo las llantas (sin reencauches): lo que muestra el módulo de Compras
  totalSoloProductos: formatCOP(f.totalSoloProductos ?? 0),
  lineasProducto: f.lineasProducto ?? 0,
  conServicios: (f.totalServicios ?? 0) > 0,
  // Reencauches que todavía esperan su precio en "Solicitudes de servicio"
  serviciosSinPrecio: f.serviciosSinPrecio ?? 0,
  cuotaInicial: formatCOP(f.cuotaInicial),
  proveedor: f.proveedor ?? '',
  motivoCancelacion: f.motivoCancelacion ?? '',
  detalle: f.detalle?.map(lineaDesdeApi),
  // Pago de contado: estado de la consignación más reciente (null = no lleva)
  pagoEstado: f.pagoEstado ?? null,
  // Pendiente / Aprobado / Rechazado (contado o cuota inicial del crédito)
  estadoPago: f.estadoPago ?? null,
  // Solicitud / Emitida / Vencida / Aceptada, con las fechas de la cotización formal
  etapa: f.etapa ?? 'Aceptada',
  emitidaEn: f.emitidaEn ?? null,
  venceEn: f.venceEn ?? null,
  // El método de pago se elige al aceptar la cotización formal
  metodoPago: f.metodoPago ?? '',
  subtotalValor: f.subtotal,
  pagos: f.pagos?.map(pagoDesdeApi),
});

/** Una consignación del pago de contado de una cotización. */
export const pagoDesdeApi = (p) => ({
  ...p,
  monto: formatCOP(p.monto),
  comprobante: esImagen(p.comprobante) ? p.comprobante : '',
  motivo: p.motivo ?? '',
  fechaTexto: fechaISO(p.fecha, { conHora: true }),
});

export const ventaDesdeApi = (f) => ({
  ...f,
  id: f.numero,
  total: formatCOP(f.total),
  interes: formatCOP(f.interes),
  cuotaInicial: formatCOP(f.cuotaInicial),
  // Vendido, cobrado y saldo (a crédito difieren; de contado coinciden)
  totalVendidoValor: f.totalVendido ?? f.total ?? 0,
  cobradoValor: f.cobrado ?? f.total ?? 0,
  saldoValor: f.saldo ?? 0,
  totalVendido: formatCOP(f.totalVendido ?? f.total),
  cobrado: formatCOP(f.cobrado ?? f.total),
  saldo: formatCOP(f.saldo ?? 0),
  cotizacion: f.cotizacion ?? '',
  // De dónde salió la venta: su cotización, el cobro de un reencauche o directa
  origen: f.cotizacion || (f.reencauche ? `Reencauche ${f.reencauche} · ${f.llantaReencauche}` : 'Venta directa'),
  proveedor: f.proveedor ?? '',
  tercero: f.tercero ?? '',
  comprobantePago: f.comprobanteUrl ?? '',
  detalle: f.detalle?.map(lineaDesdeApi),
});

export const compraDesdeApi = (f) => ({
  ...f,
  id: f.numero,
  total: formatCOP(f.total),
  cotizacion: f.cotizacion ?? '',
  detalle: f.detalle?.map((l) => ({
    productoId: l.productoId,
    producto: l.producto,
    medida: l.medida ?? '',
    precioUnitarioValor: l.precioUnitario,
    proveedorId: l.proveedorId ?? null,
    proveedor: l.proveedor ?? '',
    codigo: l.codigoProducto,
    cantidad: l.cantidad,
    unitario: formatCOP(l.precioUnitario),
    subtotal: formatCOP(l.subtotal),
    origen: l.origen,
    // Costo confirmado con el proveedor en la cotización (null = sin confirmar)
    costoConfirmado: l.costoConfirmado == null ? null : formatCOP(l.costoConfirmado),
    costoConfirmadoEn: l.costoConfirmadoEn ?? null,
    proveedorConfirmado: l.proveedorConfirmado ?? '',
  })),
});

// ---- Cartera ------------------------------------------------------------------

export const abonoDesdeApi = (f) => ({
  ...f,
  id: f.numero,
  monto: formatCOP(f.monto),
  // Pago mixto: se muestra con su desglose
  metodoPago:
    f.medioPago === 'Mixto'
      ? `Efectivo ${formatCOP(f.montoEfectivo)} + transferencia ${formatCOP(f.montoTransferencia)}`
      : f.medioPago,
  comprobante: f.comprobanteUrl ?? '',
});

export const creditoDesdeApi = (f) => ({
  ...f,
  id: f.numero,
  montoTotal: formatCOP(f.montoTotal),
  saldoPendiente: formatCOP(f.saldoPendiente),
  // Interés con el que se pactó el crédito (los anteriores a la configuración pueden no tenerlo)
  interes: f.interesPorcentaje != null ? `${Number(f.interesPorcentaje).toLocaleString('es-CO')} %` : '—',
  // Los montos en número, para las cuentas (saldo usable, abonos…)
  montoTotalValor: f.montoTotal,
  saldoValor: f.saldoPendiente,
  // Un crédito cuya venta se anuló queda "Anulado" (ya no recibe abonos)
  estado: f.anuladoEn ? 'Anulado' : estadoActivo(f.activo),
  // Sin la cuota inicial pagada, la cartera no ha empezado (no recibe abonos)
  iniciado: f.iniciado !== false,
  venta: f.venta ?? '',
  cotizacion: f.cotizacion ?? '',
  abonos: f.abonos?.map(abonoDesdeApi),
});

export const solicitudCreditoDesdeApi = (f) => ({
  ...f,
  id: f.numero,
  monto: formatCOP(f.monto),
  motivo: f.motivo ?? '',
  // Cotización-pedido que la originó (las solicitudes sueltas no tienen)
  cotizacion: f.cotizacion ?? '',
  totalCotizacion: f.totalCotizacion != null ? formatCOP(f.totalCotizacion) : '',
  cuotaInicial: f.cuotaInicial != null ? formatCOP(f.cuotaInicial) : '',
  comprobante: esImagen(f.comprobante) ? f.comprobante : '',
  // Solo en el detalle (GET /solicitudes-credito/:numero)
  detalle: f.detalle?.map(lineaDesdeApi),
});

export const solicitudServicioDesdeApi = (f) => ({
  ...f,
  id: f.numero,
  tercero: f.tercero ?? '',
  medidas: f.medidas ?? '',
  tiempoEstimado: f.tiempoEstimado ?? '',
  foto: esImagen(f.foto) ? f.foto : '',
  // El formulario usa un interruptor Sí / No
  garantia: f.garantia ? 'Sí' : 'No',
  // Pago del servicio (se cobra aparte de la cotización)
  cotizacion: f.cotizacion ?? '',
  precio: f.precio ? formatCOP(f.precio) : '',
  // Precio de compra (lo que cobra el tercero); solo lo ve el personal
  costo: f.costo ?? null,
  // Su precio va dentro del total de la cotización (se paga con ella)
  incluidoEnCotizacion: Boolean(f.incluidoEnCotizacion),
  observacionRevision: f.observacionRevision ?? '',
  motivoCancelacion: f.motivoCancelacion ?? '',
  fotos: f.fotos?.length ? f.fotos : f.foto ? [f.foto] : [],
  precioSugerido: f.precioSugerido ? formatCOP(f.precioSugerido) : '',
  pagoEstado: f.pagoEstado ?? 'Sin precio',
  pagoMedio: f.pagoMedio ?? '',
  pagoComprobante: esImagen(f.pagoComprobante) ? f.pagoComprobante : '',
  pagoFecha: f.pagoFecha ?? '',
  pagoMotivo: f.pagoMotivo ?? '',
});

/** "$ 1.968.000" → 1968000, para enviar montos escritos en un formulario. */
export const montoHaciaApi = parseCOP;
