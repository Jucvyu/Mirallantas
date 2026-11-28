import { z } from 'zod';
import {
  codigo2fa,
  correo,
  documentoSegunTipo,
  imagen,
  nombrePersona,
  numeroDocumento,
  password,
  telefono,
  texto,
  textoOpcional,
  tipoDocumento,
} from './comunes.validator.js';

/** POST /auth/login */
/** POST /auth/google — el token que Google le entregó al navegador. */
/** Token del captcha (Cloudflare Turnstile) que resolvió el navegador. */
export const captcha = z.string().max(2048).optional();

export const esquemaGoogle = z.object({
  credencial: z.string({ error: 'Falta la respuesta de Google.' }).min(20).max(4096),
  captcha,
});

export const esquemaLogin = z.object({
  correo: z.string().trim().toLowerCase().min(1, 'Escribe tu correo.').max(80),
  password: z.string().min(1, 'Escribe tu contraseña.').max(72),
  captcha,
});

/** Contraseña actual, para confirmar acciones sensibles. */
const passwordActual = z.string().max(72);

/** POST /auth/2fa/verificar — segundo paso del login. */
export const esquemaVerificar2fa = z.object({
  desafio: z.string().min(1).max(1000),
  codigo: codigo2fa,
});

/** POST /auth/2fa/activar */
export const esquemaActivar2fa = z.object({ codigo: codigo2fa });

/** POST /auth/2fa/desactivar */
export const esquemaDesactivar2fa = z.object({ passwordActual, codigo: codigo2fa });

/** POST /auth/registro — cuenta nueva de cliente desde el login. */
export const esquemaRegistro = z.object({
  nombre: nombrePersona(80),
  tipoDocumento,
  numeroDocumento,
  telefono,
  municipio: textoOpcional(60),
  barrio: textoOpcional(60),
  direccion: textoOpcional(80),
  direccionDetalle: textoOpcional(120),
  correo,
  password,
  captcha,
  // Sin aceptar los términos y condiciones no se crea la cuenta
  aceptaTerminos: z.literal(true, { error: 'Debes aceptar los términos y condiciones para crear tu cuenta.' }),
}).superRefine(documentoSegunTipo);

/**
 * PUT /auth/yo — el usuario edita su propio perfil. El rol y el estado no
 * están aquí a propósito: nadie se cambia su propio rol. Si los envía, Zod
 * simplemente los ignora.
 */
export const esquemaPerfil = z
  .object({
    nombre: nombrePersona(80),
    tipoDocumento,
    numeroDocumento,
    correo,
    telefono: telefono.nullable(),
    municipio: textoOpcional(60),
    barrio: textoOpcional(60),
    direccion: textoOpcional(80),
    direccionDetalle: textoOpcional(120),
    foto: imagen.nullable(),
    // Obligatoria para cambiar el correo
    passwordActual,
    // La contraseña no se cambia desde el perfil: solo si se olvida
    // (POST /auth/recuperar/…). Si llega, se rechaza con un aviso claro.
    password: z.never({ error: 'La contraseña solo se cambia con "¿Olvidaste tu contraseña?".' }),
  })
  .partial()
  .superRefine(documentoSegunTipo);

// ---- ¿Olvidaste tu contraseña? ---------------------------------------------------

/** Id de una solicitud de recuperación (UUID). */
const solicitud = z.uuid({ error: 'La solicitud no es válida. Vuelve a empezar.' });

/** POST /auth/recuperar/solicitar */
export const esquemaSolicitarRecuperacion = z.object({ correo, captcha });

/** POST /captcha/verificar — solo el captcha (p. ej. antes de abrir WhatsApp). */
export const esquemaCaptcha = z.object({ captcha });

/** POST /auth/recuperar/verificar */
export const esquemaVerificarRecuperacion = z.object({ solicitud, codigo: codigo2fa });

/** POST /auth/recuperar/cambiar */
export const esquemaCambiarRecuperacion = z.object({ solicitud, password });
