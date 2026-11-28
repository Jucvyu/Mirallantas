// =========================================================================
// Servicio de la configuración central (Configuración → Empresa).
//
//   publica()  sin sesión: WhatsApp y contacto de la empresa, municipios con
//              entrega gratis e interés de los créditos (landing y portal)
//   obtener()  todo, para la pantalla del Administrador
// =========================================================================

import { api } from './http';

export const configuracionService = {
  async publica() {
    const { datos } = await api('/configuracion/publica');
    return datos;
  },
  async obtener() {
    const { datos } = await api('/configuracion');
    return datos;
  },
  async guardarEmpresa(empresa) {
    const { datos } = await api('/configuracion/empresa', { metodo: 'PUT', cuerpo: empresa });
    return datos;
  },
  async guardarInteres(interesCreditoPorcentaje) {
    const { datos } = await api('/configuracion/interes', { metodo: 'PUT', cuerpo: { interesCreditoPorcentaje } });
    return datos;
  },
  async crearMunicipio(municipio) {
    const { datos } = await api('/configuracion/municipios', { metodo: 'POST', cuerpo: municipio });
    return datos;
  },
  async actualizarMunicipio(id, cambios) {
    const { datos } = await api(`/configuracion/municipios/${id}`, { metodo: 'PATCH', cuerpo: cambios });
    return datos;
  },
  async eliminarMunicipio(id) {
    await api(`/configuracion/municipios/${id}`, { metodo: 'DELETE' });
  },
};
