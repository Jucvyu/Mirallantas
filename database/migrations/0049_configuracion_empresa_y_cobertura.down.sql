-- Revierte 0049. Las filas de empresa con datos vacíos impedirían volver a
-- exigirlos: se completan con un guion antes de restaurar NOT NULL.
DROP TABLE IF EXISTS municipio;
DROP TABLE IF EXISTS configuracion;
UPDATE empresa SET razon_social = COALESCE(razon_social, nombre), nit = COALESCE(nit, '-'),
                   direccion = COALESCE(direccion, '-'), telefono = COALESCE(telefono, '-'),
                   correo = COALESCE(correo, '-');
ALTER TABLE empresa
  DROP COLUMN IF EXISTS departamento,
  DROP COLUMN IF EXISTS whatsapp,
  DROP COLUMN IF EXISTS info_adicional,
  ALTER COLUMN razon_social SET NOT NULL,
  ALTER COLUMN nit SET NOT NULL,
  ALTER COLUMN direccion SET NOT NULL,
  ALTER COLUMN telefono SET NOT NULL,
  ALTER COLUMN correo SET NOT NULL;
