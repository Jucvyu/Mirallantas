import { Router } from 'express';
import * as controlador from '../controllers/empresa.controller.js';
import { autenticar } from '../middleware/auth.js';

/**
 * Rutas de la empresa (/api/empresa).
 *
 *   GET /   cualquier usuario con sesión (la usan los comprobantes)
 *
 * Los edita el Administrador en Configuración → Empresa
 * (PUT /api/configuracion/empresa).
 */
export const rutasEmpresa = Router();
rutasEmpresa.use(autenticar);

rutasEmpresa.get('/', controlador.obtener);
