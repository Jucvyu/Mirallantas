// =========================================================================
// Direcciones por partes: municipio · barrio · dirección · descripción.
// =========================================================================

/**
 * Una sola línea legible (la misma que imprime la API en los PDF):
 *   "Calle 30 # 76-25, Belén, Medellín (Local al lado de la estación)"
 * Las direcciones viejas solo tienen la calle: salen tal cual.
 */
export function textoDireccion({ direccion, barrio, municipio, detalle } = {}) {
  const linea = [direccion, barrio, municipio].map((p) => String(p ?? '').trim()).filter(Boolean).join(', ');
  const extra = String(detalle ?? '').trim();
  if (!linea) return extra;
  return extra ? `${linea} (${extra})` : linea;
}

/** Dirección de la ficha del cliente (perfil o cliente elegido). */
export const direccionDeCliente = (c) =>
  textoDireccion({ direccion: c?.direccion, barrio: c?.barrio, municipio: c?.municipio, detalle: c?.direccionDetalle });

/** Dirección de despacho de una cotización-pedido. */
export const direccionDeEntrega = (c) =>
  textoDireccion({
    direccion: c?.direccionEntrega,
    barrio: c?.barrioEntrega,
    municipio: c?.municipioEntrega,
    detalle: c?.detalleEntrega,
  });

/**
 * Errores de los campos obligatorios de CamposDireccion (municipio y
 * dirección); barrio y descripción son opcionales.
 */
export function erroresDireccion(valor, { obligatorio = true } = {}) {
  if (!obligatorio) return {};
  const e = {};
  if (!String(valor.municipio ?? '').trim()) e.municipio = 'Escribe o elige el municipio';
  if (!String(valor.direccion ?? '').trim()) e.direccion = 'Escribe la dirección (calle y número)';
  else if (valor.direccion.trim().length > 80) e.direccion = 'Máximo 80 caracteres';
  return e;
}

/**
 * Campos de dirección para los formularios por esquema (FormModal): perfil,
 * registro. El municipio se busca en la lista de la empresa o se escribe.
 */
export function camposDireccion(municipios = []) {
  return [
    {
      key: 'municipio',
      label: 'Municipio',
      type: 'buscador',
      permitirNuevo: true,
      options: municipios.map((m) => m.nombre),
      placeholderBusqueda: 'Escribe o elige el municipio',
    },
    { key: 'barrio', label: 'Barrio', placeholder: 'Belén' },
    { key: 'direccion', label: 'Dirección', placeholder: 'Calle 30 # 76-25' },
    { key: 'direccionDetalle', label: 'Descripción adicional', placeholder: 'Local al lado de la estación de gasolina' },
  ];
}
