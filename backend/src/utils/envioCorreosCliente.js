import { config } from '../config.js';
import * as clientesModel from '../models/clientes.model.js';
import * as correos from '../models/correosCliente.model.js';
import * as cotizacionesModel from '../models/cotizaciones.model.js';
import * as empresaModel from '../models/empresa.model.js';
import { pesos } from '../reglas.js';
import { correoCliente, fechaTexto } from '../views/correoCliente.view.js';
import { enviarCorreo } from './correo.js';

/**
 * Envío de los correos al cliente (cola `correo_cliente`, migración 0055).
 *
 * Igual que el comprobante de venta: los controladores dejan el correo en
 * cola dentro de su transacción y aquí, fuera de ella, se arma y se envía.
 * Un fallo del correo nunca deshace el cambio; se reintenta con esperas
 * crecientes hasta MAX_INTENTOS. `FOR UPDATE SKIP LOCKED` evita que dos
 * procesos manden el mismo correo.
 */

export const MAX_INTENTOS = 5;
/** Espera antes del siguiente intento: 1, 5, 15 y 60 minutos. */
const ESPERAS_MIN = [1, 5, 15, 60];

let enCurso = null;

/** Procesa los correos pendientes. Nunca lanza; si ya hay una pasada en curso, devuelve esa. */
export function procesarCorreosCliente() {
  if (!enCurso) {
    enCurso = procesar()
      .catch((e) => {
        if (!config.esPrueba) console.error('No se pudieron procesar los correos al cliente:', e.message);
      })
      .finally(() => {
        enCurso = null;
      });
  }
  return enCurso;
}

async function procesar() {
  for (let vuelta = 0; vuelta < 50; vuelta += 1) {
    const correo = await correos.tomarSiguiente();
    if (!correo) return;
    await enviarUno(correo);
  }
}

/** Dirección del portal para el botón del correo (el primer origen permitido del frontend). */
function enlacePortal(ruta) {
  const base = config.corsOrigenes?.[0];
  return base ? `${base.replace(/\/$/, '')}${ruta}` : null;
}

async function enviarUno(fila) {
  try {
    const [cliente, empresa] = await Promise.all([clientesModel.paraDocumento(fila.clienteId), empresaModel.obtener()]);
    if (!cliente?.correo) {
      await correos.cerrar(fila.id, 'Sin correo', { error: 'El cliente no tiene correo registrado.' });
      return;
    }
    const contenido = await contenidoDe(fila);
    if (!contenido) {
      await correos.cerrar(fila.id, 'Fallido', { error: `El documento ${fila.referencia} ya no existe.` });
      return;
    }
    const correo = correoCliente({ ...contenido, nombre: cliente.nombre, empresa });
    await enviarCorreo({ para: cliente.correo, asunto: correo.asunto, texto: correo.texto, html: correo.html });
    await correos.cerrar(fila.id, 'Enviado', { correo: cliente.correo });
  } catch (error) {
    const ultimo = fila.intentos >= MAX_INTENTOS;
    const minutos = ESPERAS_MIN[Math.min(fila.intentos - 1, ESPERAS_MIN.length - 1)];
    await correos.reintentar(fila.id, { ultimo, error: error.message, minutos });
    if (!config.esPrueba) console.error(`No se pudo enviar el correo ${fila.tipo} (${fila.id}):`, error.message);
  }
}

// ---------------------------------------------------------------------------
// Contenido de cada tipo de correo
// ---------------------------------------------------------------------------

/** La cotización con su detalle, o null si ya no existe. */
async function cotizacionCompleta(numero) {
  try {
    const cotizacion = await cotizacionesModel.buscarPorNumero(numero);
    return { cotizacion, lineas: await cotizacionesModel.lineas(cotizacion.id) };
  } catch (error) {
    if (error.estado === 404) return null;
    throw error;
  }
}

/** Filas de totales de la tabla del detalle. */
function totalesDe(c) {
  const conPrecio = c.etapa !== 'Solicitud';
  return [
    ['Subtotal', conPrecio ? pesos(c.subtotal) : 'Por confirmar'],
    c.interes > 0 ? [`Interés del crédito${c.interesPorcentaje ? ` (${c.interesPorcentaje} %)` : ''}`, pesos(c.interes)] : null,
    ['Total', conPrecio ? pesos(c.total || c.subtotal) : 'Por confirmar', true],
  ].filter(Boolean);
}

/** Datos de la cabecera de una cotización. */
const datosCotizacion = (c) => [
  ['Cotización', c.numero],
  ['Fecha', fechaTexto(c.fecha)],
  ['Entrega', c.modoEntrega === 'Recoge' ? 'Recoge en el local' : c.direccionEntrega],
  c.metodoPago ? ['Forma de pago', c.metodoPago === 'Crédito' ? `Crédito a ${c.plazoDias} días` : 'Contado'] : null,
];

const ASUNTO = (texto, referencia) => `${texto} · ${referencia}`;

/** Arma el contenido según el tipo. Devuelve null si el documento ya no existe. */
async function contenidoDe({ tipo, referencia, datos }) {
  // ---- Cotizaciones y sus pagos: llevan el detalle completo
  if (tipo.startsWith('cotizacion-') || tipo.startsWith('pago-')) {
    const completa = await cotizacionCompleta(referencia);
    if (!completa) return null;
    const { cotizacion: c, lineas } = completa;
    const base = {
      datos: datosCotizacion(c).filter(Boolean),
      lineas,
      totales: totalesDe(c),
      enlace: enlacePortal('/portal/pedidos'),
    };

    if (tipo === 'cotizacion-recibida') {
      const conPrecio = c.etapa !== 'Solicitud';
      return {
        ...base,
        asunto: ASUNTO('Recibimos tu cotización', c.numero),
        titulo: 'Tu cotización se procesó correctamente',
        intro: conPrecio
          ? `Registramos tu cotización ${c.numero}. Ya tiene precio: revísala y acéptala desde tu portal.`
          : `Registramos tu solicitud de cotización ${c.numero}. Vamos a confirmar los precios con el proveedor y te avisamos por este medio.`,
        estado: conPrecio ? { tono: 'exito', texto: 'Cotización lista para aceptar' } : { tono: 'info', texto: 'Precios por confirmar' },
      };
    }
    if (tipo === 'cotizacion-emitida') {
      return {
        ...base,
        datos: [...base.datos, ['Válida hasta', fechaTexto(c.venceEn)]],
        asunto: ASUNTO('Tu cotización tiene precio', c.numero),
        titulo: `Tu cotización vale ${pesos(c.subtotal)}`,
        intro: `Confirmamos los precios de tu cotización ${c.numero}. Puedes aceptarla desde tu portal, de contado o a crédito.`,
        estado: { tono: 'exito', texto: `Total: ${pesos(c.subtotal)}` },
        cierre: c.venceEn ? `La cotización es válida hasta el ${fechaTexto(c.venceEn)}.` : null,
      };
    }
    const pago = [
      ['Monto del pago', pesos(datos.monto)],
      ['Medio de pago', datos.medioPago],
      datos.cuotaInicial ? ['Concepto', 'Cuota inicial del crédito'] : null,
    ].filter(Boolean);
    if (tipo === 'pago-subido') {
      return {
        ...base,
        datos: [...base.datos, ...pago],
        asunto: ASUNTO('Recibimos tu pago', c.numero),
        titulo: 'Tu pago se subió correctamente',
        intro: `El pago de tu cotización ${c.numero} quedó registrado en la página. Lo vamos a verificar y te avisamos el resultado.`,
        estado: { tono: 'alerta', texto: 'Pendiente de verificación' },
      };
    }
    if (tipo === 'pago-aprobado') {
      return {
        ...base,
        datos: [...base.datos, ...pago],
        asunto: ASUNTO('Pago aprobado', c.numero),
        titulo: 'Tu pago fue aprobado',
        intro: `Verificamos el pago de tu cotización ${c.numero}. Tu pedido sigue su proceso normal.`,
        estado: { tono: 'exito', texto: 'Pago aprobado' },
      };
    }
    if (tipo === 'pago-rechazado') {
      return {
        ...base,
        datos: [...base.datos, ...pago, ['Motivo', datos.motivo]],
        asunto: ASUNTO('Pago rechazado', c.numero),
        titulo: 'Tu pago no fue aprobado',
        intro: `No pudimos verificar el pago de tu cotización ${c.numero}.`,
        estado: { tono: 'error', texto: `Pago rechazado: ${datos.motivo}` },
        cierre: 'Puedes volver a subir el pago desde "Mis cotizaciones" en tu portal.',
      };
    }
  }

  // ---- Créditos
  const enlaceCartera = enlacePortal('/portal/cartera');
  const datosCredito = [
    ['Solicitud', referencia],
    datos.cotizacion ? ['Cotización', datos.cotizacion] : null,
    datos.monto !== undefined ? ['Monto a financiar', pesos(datos.monto)] : null,
    datos.plazoDias ? ['Plazo', `${datos.plazoDias} días`] : null,
  ].filter(Boolean);
  if (tipo === 'credito-solicitado') {
    return {
      asunto: ASUNTO('Recibimos tu solicitud de crédito', referencia),
      titulo: 'Tu solicitud de crédito se recibió',
      intro: 'Vamos a estudiar tu solicitud de crédito y te avisamos por este medio cuando tengamos una respuesta.',
      estado: { tono: 'alerta', texto: 'En estudio' },
      datos: datosCredito,
      enlace: enlaceCartera,
    };
  }
  if (tipo === 'credito-aprobado') {
    return {
      asunto: ASUNTO('Crédito aprobado', referencia),
      titulo: 'Tu crédito fue aprobado',
      intro: datos.cuotaInicial
        ? `Para continuar con la cotización ${datos.cotizacion}, paga la cuota inicial desde "Mis cotizaciones".`
        : 'Tu crédito ya aparece en "Mi cartera". Desde allí puedes registrar tus abonos.',
      estado: { tono: 'exito', texto: 'Crédito aprobado' },
      datos: [...datosCredito, datos.cuotaInicial ? ['Cuota inicial por pagar', pesos(datos.cuotaInicial)] : null].filter(Boolean),
      enlace: datos.cuotaInicial ? enlacePortal('/portal/pedidos') : enlaceCartera,
    };
  }
  if (tipo === 'credito-rechazado') {
    return {
      asunto: ASUNTO('Crédito no aprobado', referencia),
      titulo: 'Tu crédito no fue aprobado',
      intro: 'Revisamos tu solicitud de crédito y esta vez no fue aprobada.',
      estado: { tono: 'error', texto: `Motivo: ${datos.motivo}` },
      datos: datosCredito,
      cierre: 'Si quieres, puedes pagar de contado o comunicarte con nosotros para revisar otras opciones.',
      enlace: enlaceCartera,
    };
  }
  if (tipo === 'credito-pagado') {
    return {
      asunto: ASUNTO('¡Pagaste todo tu crédito!', referencia),
      titulo: 'Tu crédito ya está pagado',
      intro: `Recibimos el último pago de tu crédito ${referencia}: ya está pagado en su totalidad. ¡Gracias por cumplir!`,
      estado: { tono: 'exito', texto: 'Crédito pagado · saldo pendiente $ 0' },
      datos: [
        ['Crédito', referencia],
        datos.montoTotal !== undefined ? ['Monto del crédito', pesos(datos.montoTotal)] : null,
        ['Saldo pendiente', pesos(0)],
      ].filter(Boolean),
      cierre: 'Como ya no tienes un crédito abierto, puedes solicitar otro cuando lo necesites desde tu portal.',
      enlace: enlaceCartera,
    };
  }
  if (tipo === 'credito-por-vencer') {
    return {
      asunto: ASUNTO('Tu crédito vence pronto', referencia),
      titulo: `Tu crédito vence el ${fechaTexto(datos.fechaLimite)}`,
      intro: `Te recordamos que tu crédito ${referencia} vence en ${datos.dias} ${datos.dias === 1 ? 'día' : 'días'} y aún tiene saldo pendiente.`,
      estado: { tono: 'alerta', texto: `Saldo pendiente: ${pesos(datos.saldo)}` },
      datos: [
        ['Crédito', referencia],
        ['Fecha límite', fechaTexto(datos.fechaLimite)],
        ['Saldo pendiente', pesos(datos.saldo)],
      ],
      cierre: 'Puedes registrar tus abonos desde "Mi cartera" en tu portal.',
      enlace: enlaceCartera,
    };
  }

  // ---- Abonos
  const datosAbono = [
    ['Abono', referencia],
    datos.credito ? ['Crédito', datos.credito] : null,
    ['Monto', pesos(datos.monto)],
    ['Medio de pago', datos.medioPago],
    datos.saldo !== undefined ? ['Saldo pendiente', pesos(datos.saldo)] : null,
  ].filter(Boolean);
  if (tipo === 'abono-registrado') {
    return {
      asunto: ASUNTO('Recibimos tu abono', referencia),
      titulo: 'Tu abono se registró correctamente',
      intro: 'Tu abono quedó registrado en la página. Lo vamos a verificar y te avisamos el resultado.',
      estado: { tono: 'alerta', texto: 'Pendiente de verificación' },
      datos: datosAbono,
      enlace: enlaceCartera,
    };
  }
  if (tipo === 'abono-confirmado') {
    return {
      asunto: ASUNTO('Abono confirmado', referencia),
      titulo: 'Tu abono fue confirmado',
      intro: `Recibimos tu abono de ${pesos(datos.monto)}. Tu saldo ya se actualizó.`,
      estado: { tono: 'exito', texto: 'Abono confirmado' },
      datos: datosAbono,
      enlace: enlaceCartera,
    };
  }
  if (tipo === 'abono-rechazado') {
    return {
      asunto: ASUNTO('Abono rechazado', referencia),
      titulo: 'Tu abono no fue aprobado',
      intro: 'No pudimos verificar tu abono.',
      estado: { tono: 'error', texto: `Motivo: ${datos.motivo}` },
      datos: datosAbono,
      cierre: 'Puedes volver a registrar el abono desde "Mi cartera" en tu portal.',
      enlace: enlaceCartera,
    };
  }
  throw new Error(`Tipo de correo desconocido: ${tipo}`);
}
