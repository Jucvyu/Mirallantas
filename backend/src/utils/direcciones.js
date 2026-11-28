/**
 * Dirección por partes (migración 0054) en una sola línea legible:
 *   "Calle 30 # 76-25, Belén, Medellín (Local al lado de la estación)"
 * Las direcciones viejas solo tienen la calle: salen tal cual.
 */
export function textoDireccion({ direccion, barrio, municipio, detalle } = {}) {
  const linea = [direccion, barrio, municipio].map((p) => String(p ?? '').trim()).filter(Boolean).join(', ');
  const extra = String(detalle ?? '').trim();
  if (!linea) return extra || '';
  return extra ? `${linea} (${extra})` : linea;
}
