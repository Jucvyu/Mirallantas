import { z } from 'zod';
import { correo, esquemaId, imagen, objetoEstricto, telefono, texto, textoOpcional } from './comunes.validator.js';

export { esquemaId };

/** Texto opcional donde "vacío" se guarda como null. */
const opcional = (max) => textoOpcional(max);

/** PUT /configuracion/empresa — datos que encabezan todos los PDF. */
export const esquemaEmpresa = objetoEstricto(
  {
    nombre: texto(80),
    razonSocial: opcional(120),
    nit: z
      .string()
      .trim()
      .max(20, 'Máximo 20 caracteres.')
      .refine((v) => v === '' || /^[0-9][0-9.\-\s]*[0-9]$/.test(v), { error: 'Escribe el NIT con números (p. ej. 900123456-7).' })
      .transform((v) => v || null)
      .nullable()
      .optional(),
    direccion: opcional(120),
    municipio: opcional(60),
    departamento: opcional(60),
    telefono: z.union([z.literal('').transform(() => null), telefono]).nullable().optional(),
    whatsapp: z.union([z.literal('').transform(() => null), telefono]).nullable().optional(),
    correo: z.union([z.literal('').transform(() => null), correo]).nullable().optional(),
    infoAdicional: opcional(200),
    logoUrl: imagen.nullable().optional(),
  },
  'Este dato no es parte de la empresa.',
);

/** PUT /configuracion/interes */
export const esquemaInteres = z.strictObject({
  interesCreditoPorcentaje: z.coerce
    .number({ error: 'Escribe el porcentaje como un número (p. ej. 3,3).' })
    .refine(Number.isFinite, { error: 'Escribe el porcentaje como un número (p. ej. 3,3).' })
    .min(0, 'El porcentaje no puede ser negativo.')
    .max(100, 'El porcentaje no puede superar el 100 %.')
    .transform((v) => Math.round(v * 1000) / 1000),
});

/** POST /configuracion/municipios */
export const esquemaMunicipio = z.strictObject({
  nombre: texto(60),
  departamento: texto(60).optional(),
  entregaGratis: z.boolean().optional(),
  activo: z.boolean().optional(),
});

/** PATCH /configuracion/municipios/:id */
export const esquemaCambioMunicipio = esquemaMunicipio.partial();
