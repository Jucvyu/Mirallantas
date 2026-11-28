// =========================================================================
// Servicios de la cartera: créditos, abonos, solicitudes de crédito y
// solicitudes de servicio (reencauche).
// =========================================================================

import {
  abonoDesdeApi,
  creditoDesdeApi,
  idPorNombre,
  imagenCambiada,
  solicitudCreditoDesdeApi,
  solicitudServicioDesdeApi,
} from './adaptadores';
import { api, conClave, descargarArchivo } from './http';
import { crearServicio } from './recurso';
import { parseCOP, vacioANull } from '../utils/formato';

// ---- Créditos -------------------------------------------------------------------

/** Formulario "Nuevo crédito": { cotizacion, valor, plazo } → cuerpo de la API. */
const creditoHaciaApi = (v) => ({ cotizacion: v.cotizacion, montoTotal: parseCOP(v.valor), plazoDias: v.plazo });

const creditosBase = crearServicio({ ruta: '/creditos', desdeApi: creditoDesdeApi, haciaApi: creditoHaciaApi });

export const creditosService = {
  ...creditosBase,

  /** Activa o desactiva un crédito. */
  cambiarEstado: (fila, estado) => creditosBase.enviar(fila, { activo: estado === 'Activo' }),

  /**
   * Registra un abono a un crédito (lo usan el asesor y el cliente dueño).
   * Queda "Pendiente" hasta que un asesor lo confirme.
   *   datos: { credito, monto, medioPago, comprobante, claveIdempotencia }
   */
  async registrarAbono({ credito, monto, medioPago, comprobante, claveIdempotencia }) {
    const { datos } = await api(`/creditos/${encodeURIComponent(credito)}/abonos`, {
      metodo: 'POST',
      cuerpo: { monto, medioPago, comprobante: comprobante || null },
      // Si el envío se repite, la API devuelve el mismo abono en vez de duplicarlo
      cabecerasExtra: conClave(claveIdempotencia),
    });
    return datos;
  },
};

// ---- Abonos ---------------------------------------------------------------------

/** Edición de un abono pendiente: solo se envía lo que cambió, más el estado. */
const abonoHaciaApi = (v, fila) => ({
  ...(parseCOP(v.monto) !== parseCOP(fila.monto) ? { monto: parseCOP(v.monto) } : {}),
  ...(v.metodoPago !== fila.metodoPago ? { medioPago: v.metodoPago } : {}),
  estado: v.estado,
});

const abonosBase = crearServicio({ ruta: '/abonos', desdeApi: abonoDesdeApi, haciaApi: abonoHaciaApi, metodoEditar: 'PATCH' });

export const abonosService = {
  /** Comprobante del abono confirmado, en PDF tipo tirilla (lo genera la API). */
  descargarPdf: (numero) => descargarArchivo(`/abonos/${encodeURIComponent(numero)}/pdf`, `Abono-${numero}.pdf`),
  ...abonosBase,

  /**
   * Facturas (ventas a crédito con saldo) para el buscador del abono.
   * `clienteId` limita a las de un cliente.
   */
  async facturas(clienteId) {
    const { datos } = await api(`/abonos/facturas${clienteId ? `?clienteId=${encodeURIComponent(clienteId)}` : ''}`);
    return datos;
  },

  /**
   * Abono del asesor sobre una factura: la API lo guarda confirmado y resta
   * el saldo en la misma operación. La clave evita duplicarlo si el envío
   * se repite.
   */
  async crear({ factura, monto, medioPago, montoEfectivo, montoTransferencia, comprobante, claveIdempotencia }) {
    const { datos } = await api('/abonos', {
      metodo: 'POST',
      cuerpo: { factura, monto, medioPago, montoEfectivo, montoTransferencia, comprobante: comprobante || null },
      cabecerasExtra: conClave(claveIdempotencia),
    });
    return datos;
  },
  /**
   * Confirmar o rechazar (al confirmar, la API descuenta el saldo). Al
   * rechazar, `motivo` le explica al cliente por qué debe volver a subirlo.
   */
  cambiarEstado: (fila, estado, motivo) => abonosBase.enviar(fila, { estado, motivo: motivo || undefined }),
};

// ---- Solicitudes de crédito ---------------------------------------------------------

/** Al crear: cliente, monto y plazo. Al revisar: estado y motivo. */
function solicitudCreditoHaciaApi(v, fila, contexto) {
  if (fila) return { estado: v.estado, motivo: vacioANull(v.motivo) };
  return {
    // Desde el portal no hay cliente que elegir: la API usa el de la sesión
    // El buscador del panel entrega el id real del cliente
    clienteId: v.clienteId || (contexto?.clientes ? idPorNombre(contexto.clientes, v.cliente, 'nombreCompleto') : undefined),
    monto: parseCOP(v.monto),
    plazoDias: Number(v.plazoDias),
  };
}

const solicitudesCreditoBase = crearServicio({
  ruta: '/solicitudes-credito',
  desdeApi: solicitudCreditoDesdeApi,
  haciaApi: solicitudCreditoHaciaApi,
  metodoEditar: 'PATCH',
});

export const solicitudesCreditoService = {
  ...solicitudesCreditoBase,
  /** Aprobar (abre el crédito) o rechazar (exige motivo). */
  cambiarEstado: (fila, estado) => solicitudesCreditoBase.enviar(fila, { estado }),
  /** No aprobar con su motivo (la cotización se rechaza). */
  rechazar: (fila, motivo) => solicitudesCreditoBase.enviar(fila, { estado: 'Rechazada', motivo }),
};

// ---- Solicitudes de servicio (reencauche) --------------------------------------------

/** Formulario → API: los nombres elegidos viajan como ids. */
function solicitudServicioHaciaApi(v, fila, { clientes, terceros }) {
  return {
    ...(fila ? { estado: v.estado } : { clienteId: v.clienteId || idPorNombre(clientes, v.cliente, 'nombreCompleto') }),
    // El servicio no se elige: siempre es "Reencauche" (lo pone la API)
    terceroId: v.terceroId !== undefined ? v.terceroId || null : idPorNombre(terceros, v.tercero, 'nombreRazonSocial'),
    fecha: vacioANull(v.fecha) ?? undefined,
    cantidad: Number(v.cantidad),
    medidas: vacioANull(v.medidas),
    descripcion: v.descripcion,
    foto: imagenCambiada(v.foto, fila?.foto),
    estadoEvidencia: v.estadoEvidencia || undefined,
    tiempoEstimado: vacioANull(v.tiempoEstimado),
    garantia: v.garantia === 'Sí' || v.garantia === true,
    // El valor del servicio solo viaja si se escribió o cambió
    ...(fila && parseCOP(v.precio) && parseCOP(v.precio) !== parseCOP(fila.precio) ? { precio: parseCOP(v.precio) } : {}),
  };
}

const solicitudesServicioBase = crearServicio({
  ruta: '/solicitudes-servicio',
  desdeApi: solicitudServicioDesdeApi,
  haciaApi: solicitudServicioHaciaApi,
  metodoEditar: 'PATCH',
});

export const solicitudesServicioService = {
  ...solicitudesServicioBase,
  // Cancelar exige el motivo
  cambiarEstado: (fila, estado, motivo) =>
    solicitudesServicioBase.enviar(fila, { estado, ...(motivo ? { motivoCancelacion: motivo } : {}) }),
  /** Asigna el valor del servicio (el cliente recibe el aviso para pagarlo). */
  /** Precio de compra (tercero) y de venta (cliente): se envía solo lo que cambió. */
  asignarPrecio: (fila, { costo, precio }) => solicitudesServicioBase.enviar(fila, { costo, precio }),
  /** Revisión de la carcasa: Apta (la aprueba y bloquea sus datos) o No apta, con su observación. */
  revisarCarcasa: (fila, { estadoEvidencia, observacionRevision, garantia }) =>
    solicitudesServicioBase.enviar(fila, { estadoEvidencia, observacionRevision, garantia }),
  /** Aprobar o rechazar el pago del servicio (rechazar exige el motivo). */
  revisarPago: (fila, estado, motivo) =>
    solicitudesServicioBase.enviar(fila, { estado, motivo: motivo || undefined }, { metodo: 'POST', sufijo: '/pago' }),
};
