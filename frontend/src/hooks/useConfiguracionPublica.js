import { useEffect, useState } from 'react';
import { WHATSAPP_EMPRESA } from '../config';
import { configuracionService } from '../services';
import { useAlCambiar } from './useAlCambiar';

/**
 * Configuración pública de la empresa (no pide sesión): WhatsApp, contacto,
 * municipios con entrega gratis e interés de los créditos.
 *
 * Se pide una sola vez por carga de la página (la comparten todas las
 * pantallas) y se vuelve a pedir si el Administrador la cambia. Mientras
 * llega, el WhatsApp es el de respaldo de src/config.js.
 */

let enMemoria = null;
let pendiente = null;
const oyentes = new Set();

function cargar({ forzar = false } = {}) {
  if (!forzar && enMemoria) return Promise.resolve(enMemoria);
  if (!pendiente) {
    pendiente = configuracionService
      .publica()
      .then((datos) => {
        enMemoria = datos;
        oyentes.forEach((o) => o(datos));
        return datos;
      })
      .catch(() => enMemoria)
      .finally(() => {
        pendiente = null;
      });
  }
  return pendiente;
}

/** Solo dígitos con indicativo: 3108976943 → 573108976943. */
export function numeroWhatsApp(texto) {
  const digitos = String(texto ?? '').replace(/\D/g, '');
  if (!digitos) return '';
  return digitos.length === 10 && digitos.startsWith('3') ? `57${digitos}` : digitos;
}

/** Quita tildes y mayúsculas para comparar nombres de municipio. */
export const normalizarMunicipio = (nombre) =>
  String(nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

export function useConfiguracionPublica() {
  const [datos, setDatos] = useState(enMemoria);

  useEffect(() => {
    oyentes.add(setDatos);
    cargar().then((d) => d && setDatos(d));
    return () => oyentes.delete(setDatos);
  }, []);

  // El Administrador cambió la configuración: se vuelve a pedir
  useAlCambiar(() => cargar({ forzar: true }), ['configuracion']);

  const municipios = datos?.municipios ?? [];
  return {
    cargando: !datos,
    empresa: datos?.empresa ?? null,
    municipios,
    interesCreditoPorcentaje: datos?.interesCreditoPorcentaje ?? null,
    whatsapp: numeroWhatsApp(datos?.empresa?.whatsapp) || WHATSAPP_EMPRESA,
    /** ¿El municipio tiene entrega gratis? null si no se ha elegido. */
    cobertura(nombre) {
      if (!String(nombre ?? '').trim()) return null;
      const m = municipios.find((x) => normalizarMunicipio(x.nombre) === normalizarMunicipio(nombre));
      return { entregaGratis: Boolean(m?.entregaGratis), enLista: Boolean(m) };
    },
  };
}
