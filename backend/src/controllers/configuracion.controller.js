import * as configuracionModel from '../models/configuracion.model.js';
import * as empresaModel from '../models/empresa.model.js';
import { enviarDato, enviarSinContenido } from '../views/respuesta.view.js';

/**
 * Configuración central (solo Administrador): datos de la empresa, interés
 * de los créditos y municipios con entrega gratis. La parte pública (lo que
 * necesitan el sitio y el portal: WhatsApp y cobertura) no lleva datos
 * internos.
 */

/** GET /configuracion/publica — sin sesión. */
export async function publica(req, res) {
  const [empresa, municipios, ajustes] = await Promise.all([
    empresaModel.obtener(),
    configuracionModel.municipios({ soloActivos: true }),
    configuracionModel.obtener(),
  ]);
  enviarDato(res, {
    empresa: empresa
      ? {
          nombre: empresa.nombre,
          telefono: empresa.telefono,
          whatsapp: empresa.whatsapp,
          correo: empresa.correo,
          direccion: empresa.direccion,
          municipio: empresa.municipio,
          departamento: empresa.departamento,
        }
      : null,
    municipios: municipios.map(({ nombre, departamento, entregaGratis }) => ({ nombre, departamento, entregaGratis })),
    interesCreditoPorcentaje: ajustes.interesCreditoPorcentaje,
  });
}

/** GET /configuracion — todo, para la pantalla del administrador. */
export async function obtener(req, res) {
  const [empresa, municipios, ajustes] = await Promise.all([
    empresaModel.obtener(),
    configuracionModel.municipios(),
    configuracionModel.obtener(),
  ]);
  enviarDato(res, { empresa, municipios, ...ajustes });
}

/** PUT /configuracion/empresa */
export async function guardarEmpresa(req, res) {
  enviarDato(res, await empresaModel.guardar(req.validado.body));
}

/** PUT /configuracion/interes — solo para los créditos que se creen desde ahora. */
export async function guardarInteres(req, res) {
  enviarDato(res, await configuracionModel.guardarInteres(req.validado.body.interesCreditoPorcentaje, req.usuario.id));
}

export async function crearMunicipio(req, res) {
  enviarDato(res, await configuracionModel.crearMunicipio(req.validado.body), 201);
}

export async function actualizarMunicipio(req, res) {
  enviarDato(res, await configuracionModel.actualizarMunicipio(req.validado.params.id, req.validado.body));
}

export async function eliminarMunicipio(req, res) {
  await configuracionModel.eliminarMunicipio(req.validado.params.id);
  enviarSinContenido(res);
}
