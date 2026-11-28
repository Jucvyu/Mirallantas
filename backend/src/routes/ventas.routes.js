import { Router } from 'express';
import * as controlador from '../controllers/ventas.controller.js';
import { autenticar, requierePermiso, soloPersonal } from '../middleware/auth.js';
import { validar } from '../middleware/validar.js';
import { esquemaAnulacion, esquemaListado, esquemaNueva } from '../validators/ventas.validator.js';

/**
 * Rutas de ventas (/api/ventas).
 *
 *   GET    /             listado (el portal solo ve las suyas)
 *   GET    /:numero      detalle con sus líneas
 *   GET    /:numero/pdf  comprobante de la venta en PDF
 *   POST   /             registra una venta directa (sin cotización)
 *   POST   /:numero/anular  anula la venta con su motivo (no se borra)
 *
 * Una venta registrada no se edita: si tiene un error, se anula. El PATCH
 * que la editaba se retiró (responde 405 con el aviso).
 */
export const rutasVentas = Router();
rutasVentas.use(autenticar, requierePermiso('Ventas'));

rutasVentas.get('/', validar(esquemaListado, 'query'), controlador.listar);
rutasVentas.get('/:numero', controlador.obtener);
rutasVentas.get('/:numero/pdf', controlador.pdf);
rutasVentas.post('/', soloPersonal, validar(esquemaNueva), controlador.crear);
rutasVentas.post('/:numero/anular', soloPersonal, validar(esquemaAnulacion), controlador.anular);
rutasVentas.patch('/:numero', soloPersonal, controlador.edicionRetirada);
