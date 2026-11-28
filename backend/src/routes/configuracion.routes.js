import { Router } from 'express';
import * as controlador from '../controllers/configuracion.controller.js';
import { autenticar, soloAdministrador } from '../middleware/auth.js';
import { validar } from '../middleware/validar.js';
import {
  esquemaCambioMunicipio,
  esquemaEmpresa,
  esquemaId,
  esquemaInteres,
  esquemaMunicipio,
} from '../validators/configuracion.validator.js';

/**
 * Rutas de la configuración central (/api/configuracion).
 *
 *   GET    /publica             sin sesión: WhatsApp, contacto, municipios con entrega gratis e interés
 *   GET    /                    todo (Administrador)
 *   PUT    /empresa             datos de la empresa (encabezan los PDF)
 *   PUT    /interes             porcentaje de interés de los créditos nuevos
 *   POST   /municipios          agrega un municipio de destino
 *   PATCH  /municipios/:id      cambia nombre, cobertura o activo
 *   DELETE /municipios/:id      quita un municipio
 */
export const rutasConfiguracion = Router();

rutasConfiguracion.get('/publica', controlador.publica);

rutasConfiguracion.use(autenticar, soloAdministrador);
rutasConfiguracion.get('/', controlador.obtener);
rutasConfiguracion.put('/empresa', validar(esquemaEmpresa), controlador.guardarEmpresa);
rutasConfiguracion.put('/interes', validar(esquemaInteres), controlador.guardarInteres);
rutasConfiguracion.post('/municipios', validar(esquemaMunicipio), controlador.crearMunicipio);
rutasConfiguracion.patch('/municipios/:id', validar(esquemaId, 'params'), validar(esquemaCambioMunicipio), controlador.actualizarMunicipio);
rutasConfiguracion.delete('/municipios/:id', validar(esquemaId, 'params'), controlador.eliminarMunicipio);
