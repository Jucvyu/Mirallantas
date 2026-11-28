// =========================================================================
// Servicios de la operación: cotizaciones-pedido, ventas y compras.
// =========================================================================

import {
  compraDesdeApi,
  cotizacionDesdeApi,
  idPorNombre,
  imagenCambiada,
  ventaDesdeApi,
} from './adaptadores';
import { api, conClave, descargarArchivo } from './http';
import { crearServicio } from './recurso';
import { parseCOP, vacioANull } from '../utils/formato';

/** Operaciones comunes de los documentos: cambiar estado y cambios sueltos. */
function conCambios(servicio) {
  return {
    ...servicio,
    /** Cambia el estado del documento (la API valida el flujo). */
    cambiarEstado: (fila, estado) => servicio.enviar(fila, { estado }),
    /** Cambios desde una celda de la tabla (p. ej. el estado de entrega). */
    actualizar: (fila, cambios) => servicio.enviar(fila, cambios),
  };
}

// ---- Cotizaciones-pedido ---------------------------------------------------------

/** Edición desde la tabla del asesor: proveedor, despacho, estados y motivo. */
function cotizacionHaciaApi(v, fila, { proveedores }) {
  return {
    proveedorId: idPorNombre(proveedores, v.proveedor, 'nombreRazonSocial'),
    // Despacho por partes (solo se envían si llegan: la API recalcula la cobertura)
    municipioEntrega: v.municipioEntrega?.trim() || undefined,
    barrioEntrega: v.barrioEntrega === undefined ? undefined : v.barrioEntrega?.trim() || null,
    direccionEntrega: v.direccionEntrega,
    detalleEntrega: v.detalleEntrega === undefined ? undefined : v.detalleEntrega?.trim() || null,
    motivoCancelacion: vacioANull(v.motivoCancelacion),
    estado: v.estado,
    estadoEntrega: v.estadoEntrega,
  };
}

const cotizacionesBase = conCambios(
  crearServicio({
    ruta: '/cotizaciones',
    desdeApi: cotizacionDesdeApi,
    haciaApi: cotizacionHaciaApi,
    metodoEditar: 'PATCH',
  }),
);

export const cotizacionesService = {
  ...cotizacionesBase,

  /**
   * Solicitud de cotización armada por un asesor ("Nueva cotización"). Solo
   * cliente, llantas y cantidades (el reencauche va aparte, en Reencauche):
   * la fecha la pone el servidor,
   * los precios se confirman al emitir y el método de pago se elige al
   * aceptar.
   *
   *   datos: { clienteId, direccion: { municipio, barrio, direccion, detalle }, lineas }
   */
  crearDesdePanel(datos) {
    const d = datos.direccion ?? {};
    return api('/cotizaciones', {
      metodo: 'POST',
      cuerpo: {
        clienteId: datos.clienteId,
        municipioEntrega: d.municipio?.trim() || null,
        barrioEntrega: d.barrio?.trim() || null,
        direccionEntrega: d.direccion?.trim() || null,
        detalleEntrega: d.detalle?.trim() || null,
        lineas: datos.lineas.map((l) => ({ tipo: 'producto', productoId: l.productoId, cantidad: l.cantidad })),
      },
    });
  },

  /**
   * El asesor verifica cada llanta con el proveedor, fija el precio de
   * venta y emite la cotización formal (vigencia de 8 días).
   *   lineas: [{ id, proveedorId, precioUnitario }]
   */
  emitir: (numero, lineas) =>
    api(`/cotizaciones/${encodeURIComponent(numero)}/emitir`, { metodo: 'POST', cuerpo: { lineas } }),

  /**
   * Acepta la cotización formal: contado (con su pago) o crédito (plazo y
   * cuota inicial). El cliente lo hace desde el portal; el asesor, por él en
   * el local.
   *   datos: { metodoPago, plazoDias, pago: { medioPago, comprobante } }
   *   (a crédito no se paga nada al aceptar: la cuota se paga ya aprobado el crédito)
   */
  aceptar(numero, datos, { desdePortal = false } = {}) {
    const esCredito = datos.metodoPago === 'Crédito';
    const conComprobante = (p) => ({ medioPago: p.medioPago, comprobante: p.comprobante || undefined });
    return api(`${desdePortal ? '/portal' : ''}/cotizaciones/${encodeURIComponent(numero)}/aceptar`, {
      metodo: 'POST',
      cuerpo: {
        metodoPago: datos.metodoPago,
        ...(esCredito ? { plazoDias: datos.plazoDias } : { pago: conComprobante(datos.pago) }),
      },
    });
  },

  /** Descarga la cotización formal en PDF. */
  descargarPdf: (numero) => descargarArchivo(`/cotizaciones/${encodeURIComponent(numero)}/pdf`, `Cotizacion-${numero}.pdf`),

  /** El asesor aprueba o rechaza la consignación del pago de contado. */
  revisarPago: (fila, estado, motivo) =>
    cotizacionesBase.enviar(fila, { estado, motivo: motivo || undefined }, { metodo: 'POST', sufijo: '/pago' }),

  /** El cliente vuelve a subir el pago de contado que fue rechazado. */
  volverAPagar: (numero, pago) =>
    api(`/portal/cotizaciones/${encodeURIComponent(numero)}/pago`, {
      metodo: 'POST',
      cuerpo: { medioPago: pago.medioPago, comprobante: pago.comprobante || undefined },
    }),

  /** Cuota inicial de un crédito ya aprobado (cliente desde el portal o asesor en el local). */
  pagarCuota: (numero, pago, { desdePortal = true } = {}) =>
    api(`${desdePortal ? '/portal' : ''}/cotizaciones/${encodeURIComponent(numero)}/cuota`, {
      metodo: 'POST',
      cuerpo: { medioPago: pago.medioPago, comprobante: pago.comprobante || undefined },
    }),

  /** El cliente cancela su cotización pendiente (sin aceptar) con su motivo. */
  cancelarDesdePortal: (numero, motivo) =>
    api(`/portal/cotizaciones/${encodeURIComponent(numero)}/cancelar`, { metodo: 'POST', cuerpo: { motivo } }),

  /**
   * Solicitud de cotización que envía un cliente desde el portal (su
   * "carro"): llantas y cantidades, sin precios ni pago. El reencauche no
   * va aquí: se pide en su propia pantalla.
   *   datos: { direccion: { municipio, barrio, direccion, detalle }, productos, claveIdempotencia }
   */
  crearDesdePortal({ modoEntrega = 'Despacho', direccion, telefono, fechaRequerida, observaciones, productos, claveIdempotencia }) {
    const recoge = modoEntrega === 'Recoge';
    return api('/cotizaciones', {
      // Si el envío se repite, la API devuelve la misma solicitud
      cabecerasExtra: conClave(claveIdempotencia),
      metodo: 'POST',
      cuerpo: {
        modoEntrega,
        // Dirección por partes: municipio, barrio, dirección y descripción
        municipioEntrega: recoge ? null : direccion?.municipio?.trim() || null,
        barrioEntrega: recoge ? null : direccion?.barrio?.trim() || null,
        direccionEntrega: recoge ? null : direccion?.direccion?.trim() || null,
        detalleEntrega: recoge ? null : direccion?.detalle?.trim() || null,
        telefonoContacto: telefono ?? null,
        fechaRequerida: fechaRequerida ?? null,
        observaciones: observaciones ?? null,
        lineas: productos.map((p) => ({ tipo: 'producto', productoId: p.id, cantidad: p.cantidad })),
      },
    });
  },
};

// ---- Ventas ----------------------------------------------------------------------

/**
 * Al crear se envía todo; al editar, solo lo que una venta deja cambiar.
 * Cliente, proveedor y tercero llegan como ids desde los buscadores.
 */
function ventaHaciaApi(v, fila, { proveedores = [], terceros = [] } = {}) {
  const proveedorId = v.proveedorId || idPorNombre(proveedores, v.proveedor, 'nombreRazonSocial');
  const terceroId = v.terceroId || idPorNombre(terceros, v.tercero, 'nombreRazonSocial');
  if (fila) {
    return {
      proveedorId,
      terceroId,
      comprobante: imagenCambiada(v.comprobantePago, fila.comprobantePago),
    };
  }
  return {
    clienteId: v.clienteId || null,
    proveedorId,
    terceroId,
    fecha: v.fecha,
    metodoPago: v.metodoPago,
    // A crédito, la API le suma el interés configurado
    total: parseCOP(v.total),
    cuotaInicial: parseCOP(v.cuotaInicial),
    comprobante: v.comprobantePago || null,
  };
}

export const ventasService = {
  ...conCambios(
    crearServicio({ ruta: '/ventas', desdeApi: ventaDesdeApi, haciaApi: ventaHaciaApi, metodoEditar: 'PATCH' }),
  ),

  /**
   * Anula la venta con su motivo (las ventas no se editan). La API guarda
   * quién, cuándo y por qué, y deja sin efecto su crédito si lo tenía.
   */
  async anular(numero, motivo) {
    const { datos } = await api(`/ventas/${encodeURIComponent(numero)}/anular`, { metodo: 'POST', cuerpo: { motivo } });
    return ventaDesdeApi(datos);
  },

  /** Descarga el comprobante de la venta en PDF (el cliente, desde su portal). */
  descargarPdf: (numero, { desdePortal = false } = {}) =>
    descargarArchivo(
      `${desdePortal ? '/portal' : ''}/ventas/${encodeURIComponent(numero)}/pdf`,
      `Comprobante-${numero}.pdf`,
    ),
};

// ---- Compras -----------------------------------------------------------------------

/**
 * Al editar viajan el detalle (si se editó) o el estado y la entrega. Al
 * crear, el formulario "Nueva compra" entrega { cotizacion, lineas }.
 */
function compraHaciaApi(v, fila) {
  // Al editar: el detalle (si se editó) o el estado y la entrega
  if (fila) return v.lineas ? { lineas: lineasCompraHaciaApi(v.lineas) } : { estado: v.estado, estadoEntrega: v.estadoEntrega };
  // Sin proveedor: la API lo toma de las llantas de la cotización
  return { cotizacion: v.cotizacion || null, lineas: lineasCompraHaciaApi(v.lineas) };
}

/** Líneas del formulario de compra → lo que pide la API. */
function lineasCompraHaciaApi(lineas) {
  return lineas.map((l) => ({
    productoId: l.id,
    cantidad: l.cantidad,
    precioUnitario: l.precioCompra,
    // Distingue lo que pedía la cotización de lo que sumó el asesor
    origen: l.deCotizacion ? 'Cotización' : 'Adicional',
    // Un adicional lleva el proveedor que se eligió al agregarlo
    ...(l.deCotizacion ? {} : { proveedorId: l.proveedorId }),
  }));
}

export const comprasService = {
  ...conCambios(
    crearServicio({ ruta: '/compras', desdeApi: compraDesdeApi, haciaApi: compraHaciaApi, metodoEditar: 'PATCH' }),
  ),

  /**
   * Productos de una cotización convertidos en líneas de compra. El precio
   * propuesto es el último costo de compra conocido (el asesor lo ajusta) y
   * cada línea dice si el precio se verificó con el proveedor al emitir la
   * cotización. Los servicios no se compran: los ejecuta un tercero.
   */
  async lineasDeCotizacion(numeroCotizacion) {
    const cotizacion = await cotizacionesService.obtener(numeroCotizacion);
    return cotizacion.detalle
      .filter((l) => l.tipo === 'producto')
      .map((l) => ({
        id: l.productoId,
        nombre: l.nombre,
        medidas: l.medida,
        precioCompra: l.costoProveedor ?? l.ultimoCosto ?? 0,
        costoConfirmadoEn: l.costoConfirmadoEn,
        proveedorConfirmado: l.costoConfirmadoEn ? l.proveedorLinea : '',
        cantidad: l.cantidad,
        deCotizacion: true,
      }));
  },

  /** Líneas de una compra ya registrada, con la forma del formulario (para editarla). */
  async lineasDeCompra(numero) {
    const compra = await comprasService.obtener(numero);
    return compra.detalle.map((l) => ({
      id: l.productoId,
      nombre: l.producto,
      medidas: l.medida,
      precioCompra: l.precioUnitarioValor,
      cantidad: l.cantidad,
      deCotizacion: l.origen === 'Cotización',
      costoConfirmadoEn: l.costoConfirmadoEn,
      proveedorConfirmado: l.proveedorConfirmado,
      proveedorId: l.proveedorId,
      proveedor: l.proveedor,
    }));
  },
};
