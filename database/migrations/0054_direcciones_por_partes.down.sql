-- Revierte 0054. Antes de borrar las partes, se juntan en la dirección
-- para no perder lo que se registró.
UPDATE cliente SET direccion = NULLIF(concat_ws(', ', direccion, barrio, municipio, direccion_detalle), '')
 WHERE municipio IS NOT NULL OR barrio IS NOT NULL OR direccion_detalle IS NOT NULL;
UPDATE cotizacion SET direccion_entrega = NULLIF(concat_ws(', ', direccion_entrega, barrio_entrega, municipio_entrega, detalle_entrega), '')
 WHERE municipio_entrega IS NOT NULL OR barrio_entrega IS NOT NULL OR detalle_entrega IS NOT NULL;
UPDATE reencauche SET direccion = NULLIF(concat_ws(', ', direccion, barrio, municipio, direccion_detalle), '')
 WHERE municipio IS NOT NULL OR barrio IS NOT NULL OR direccion_detalle IS NOT NULL;
ALTER TABLE reencauche DROP COLUMN IF EXISTS direccion_detalle, DROP COLUMN IF EXISTS barrio, DROP COLUMN IF EXISTS municipio;
ALTER TABLE cotizacion DROP COLUMN IF EXISTS entrega_gratis, DROP COLUMN IF EXISTS detalle_entrega,
  DROP COLUMN IF EXISTS barrio_entrega, DROP COLUMN IF EXISTS municipio_entrega;
ALTER TABLE cliente DROP COLUMN IF EXISTS direccion_detalle, DROP COLUMN IF EXISTS barrio, DROP COLUMN IF EXISTS municipio;
