import { HttpError } from './errores.js';

/**
 * Reglas del negocio de MiraLlantas.
 *
 * Están todas aquí para que sea fácil encontrarlas y cambiarlas. El
 * frontend tiene una copia para mostrar los cálculos mientras el usuario
 * escribe (src/constantes.js); si cambias un valor aquí, cámbialo allá
 * también. La que manda siempre es esta: el servidor vuelve a calcular y
 * a validar todo antes de guardar.
 */

/**
 * Interés de los créditos: lo configura el Administrador (tabla
 * `configuracion`, ver models/configuracion.model.js) y es el mismo para 30,
 * 60 o 90 días. Cada cotización, crédito y venta guarda el porcentaje con el
 * que se calculó: cambiarlo no altera los créditos que ya existen.
 */

export const PLAZOS_CREDITO = [30, 60, 90];

/**
 * Venta a crédito: el cliente paga una cuota inicial de al menos el 30 %
 * del total definitivo; el 70 % restante queda financiado. De contado se
 * paga el 100 %. (No aplica a las compras a proveedores.)
 */
export const CUOTA_INICIAL_PORCENTAJE = 30;
export const CUOTA_INICIAL_CREDITO = CUOTA_INICIAL_PORCENTAJE / 100;

/** Días calendario de vigencia de una cotización formal, desde que se emite. */
export const VIGENCIA_COTIZACION_DIAS = 8;

/**
 * Métodos de pago que se aceptan, tanto en el portal como en el local (los
 * demás de la tabla metodo_pago están inactivos y solo quedan en pagos antiguos).
 */
export const MEDIOS_PAGO_CLIENTE = ['Efectivo', 'Transferencia'];

/** Lanza 422 si se intenta pagar con otro método. */
export function exigirMedioAceptado(medio) {
  if (medio && !MEDIOS_PAGO_CLIENTE.includes(medio)) {
    throw new HttpError(422, `Los pagos se reciben por ${MEDIOS_PAGO_CLIENTE.join(' o ').toLowerCase()}.`);
  }
}

/**
 * Abono mínimo de un crédito, en pesos. El último pago (el que deja el saldo
 * en cero) puede ser menor.
 */
export const ABONO_MINIMO = 20_000;

/** Lanza 422 si el abono es menor al mínimo y no es el pago que salda la deuda. */
export function exigirAbonoMinimo(monto, saldo) {
  if (monto < ABONO_MINIMO && monto !== saldo) {
    throw new HttpError(422, `El abono mínimo es de ${pesos(ABONO_MINIMO)} (salvo el último pago, por el saldo exacto de ${pesos(saldo)}).`);
  }
}

/** Servicio que se asume cuando el cliente pide un reencauche (flujo anterior). */
export const SERVICIO_POR_DEFECTO = 'Reencauche';

/**
 * Reencauche por banda. Cada solicitud admite hasta 20 llantas, y el
 * cliente elige una fecha para la revisión de hoy en adelante (máximo dos
 * meses). La revisión es gratis: solo se cobra cada llanta cuando la
 * reencauchadora la entrega terminada.
 */
export const LLANTAS_POR_REENCAUCHE = 20;
export const DIAS_MAXIMOS_REVISION = 60;

/**
 * Días que una llanta reencauchada puede esperar "Lista para entregar" sin
 * que el cliente la pague. Cumplidos, pasa sola a "No pagada" y al catálogo.
 */
export const DIAS_PARA_NO_PAGADA = 30;

// Los métodos de pago (Contado, Crédito, Efectivo, Transferencia…) y los tipos de
// documento viven en la base de datos (tablas metodo_pago y
// tipo_documento). Las reglas de aquí usan sus nombres: 'Crédito', 'Efectivo'…
export const ESTADOS_EVIDENCIA = ['Pendiente de revisión', 'Apta', 'No apta'];

/**
 * Flujos de estado: desde cada estado, a cuáles se puede pasar. Un estado
 * con lista vacía es final (no se puede cambiar).
 */
export const FLUJOS = {
  cotizacion: {
    // Al confirmarse el pago (contado o cuota inicial) pasa sola a "En proceso".
    // Ya pagada no se cancela: sigue su proceso hasta completarse.
    Pendiente: ['En proceso', 'Rechazada'],
    'En proceso': ['Completada'],
    Completada: [],
    Rechazada: [],
  },
  venta: {
    Pendiente: ['Completada', 'Anulada'],
    Completada: ['Anulada'],
    Anulada: [],
  },
  compra: {
    Pendiente: ['Recibida', 'Anulada'],
    Recibida: [],
    Anulada: [],
  },
  entrega: {
    Pendiente: ['En camino', 'Cancelado'],
    'En camino': ['Entregado', 'Cancelado'],
    Entregado: [],
    Cancelado: [],
  },
  servicio: {
    Pendiente: ['En proceso', 'Cancelado'],
    'En proceso': ['Completado', 'Cancelado'],
    Completado: [],
    Cancelado: [],
  },
  abono: {
    Pendiente: ['Confirmado', 'Rechazado'],
    // Un abono confirmado por error se puede rechazar: se devuelve el saldo
    // y se resta de la venta a crédito
    Confirmado: ['Rechazado'],
    Rechazado: [],
  },
  solicitudCredito: {
    Pendiente: ['Aprobada', 'Rechazada'],
    // Pasa sola a "Aprobada" cuando se confirma el pago de la cuota inicial
    'Pendiente de cuota inicial': [],
    Aprobada: [],
    Rechazada: [],
  },
  // Solicitud de reencauche: se agenda, se revisa en persona y el cliente
  // responde la cotización. Mientras no responda, la revisión se puede
  // corregir (Cotizada → Cotizada).
  // Si el asesor propone un día distinto al que pidió el cliente, la
  // solicitud espera su confirmación ("Por confirmar").
  reencauche: {
    'Por agendar': ['Agendada', 'Por confirmar', 'Cancelada'],
    'Por confirmar': ['Agendada', 'Cancelada'],
    Agendada: ['Cotizada', 'Sin llantas aptas', 'Cancelada', 'Por confirmar'],
    Cotizada: ['Aceptada', 'No aceptada', 'Sin llantas aptas'],
    Aceptada: [],
    'No aceptada': [],
    'Sin llantas aptas': [],
    Cancelada: [],
  },
  // Orden de cada llanta apta en la reencauchadora
  ordenReencauche: {
    'Por enviar': ['En planta'],
    'En planta': ['Lista para entregar', 'Rechazada en planta'],
    // Si el cliente no la paga, pasa al catálogo como llanta reencauchada
    'Lista para entregar': ['Entregada', 'No pagada'],
    Entregada: [],
    'Rechazada en planta': [],
    'No pagada': [],
  },
};

/** Lista de todos los estados de un flujo, para validar los valores. */
export const estadosDe = (flujo) => Object.keys(FLUJOS[flujo]);

/**
 * Comprueba que se pueda pasar de `actual` a `siguiente`. Si no se puede,
 * lanza un error 422 con un mensaje que el usuario entiende.
 */
export function validarTransicion(flujo, actual, siguiente) {
  if (actual === siguiente) return;
  const permitidos = FLUJOS[flujo][actual] ?? [];
  if (!permitidos.includes(siguiente)) {
    const opciones = permitidos.length ? permitidos.join(' o ') : 'ningún otro estado';
    throw new HttpError(422, `No se puede pasar de "${actual}" a "${siguiente}". Desde "${actual}" solo se pasa a ${opciones}.`);
  }
}

/**
 * Valores de una cotización a partir del subtotal de sus líneas. Con
 * crédito se suma el interés (`porcentaje`, p. ej. 3.3 = 3,3 %) y se exige
 * la cuota inicial. Devuelve también el porcentaje aplicado (0 de contado).
 */
export function calcularTotales(subtotal, metodoPago, porcentaje = 0) {
  const esCredito = metodoPago === 'Crédito';
  const interesPorcentaje = esCredito ? Number(porcentaje) || 0 : 0;
  const interes = esCredito ? Math.round((subtotal * interesPorcentaje) / 100) : 0;
  const total = subtotal + interes;
  const cuotaMinima = cuotaMinimaDe(total, metodoPago);
  return { interes, interesPorcentaje: esCredito ? interesPorcentaje : null, total, cuotaMinima };
}

/** ¿La fecha AAAA-MM-DD cae en domingo? (se calcula en UTC: no hay desfase de zona horaria) */
export const esDomingo = (fecha) => new Date(`${String(fecha).slice(0, 10)}T00:00:00Z`).getUTCDay() === 0;

/** Mensaje cuando eligen un domingo. */
export const MENSAJE_DOMINGO = 'Los domingos no recibimos solicitudes: elige otro día.';

/**
 * Cuota inicial mínima de una venta a crédito: 30 % del total, redondeado
 * hacia arriba al peso (así nunca queda por debajo del porcentaje).
 */
export function cuotaMinimaDe(total, metodoPago) {
  // Con enteros (× 30 / 100) para no arrastrar errores de los decimales
  return metodoPago === 'Crédito' ? Math.ceil((total * CUOTA_INICIAL_PORCENTAJE) / 100) : 0;
}

/** Texto de una cifra en pesos, para los mensajes: 1500000 → "$ 1.500.000". */
export const pesos = (valor) => `$ ${Number(valor || 0).toLocaleString('es-CO')}`;
