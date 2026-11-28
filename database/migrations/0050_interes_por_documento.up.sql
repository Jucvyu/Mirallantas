-- =========================================================================
-- 0050 · Porcentaje de interés guardado en cada documento
--
-- El porcentaje de los créditos ahora lo configura el administrador
-- (configuracion.interes_credito_porcentaje). Para que un cambio no altere
-- los créditos ya pactados, cada cotización a crédito, su crédito y su venta
-- guardan el porcentaje con el que se calcularon. Los existentes se llenan
-- con el que de verdad se les aplicó (interés / subtotal).
-- =========================================================================

ALTER TABLE cotizacion ADD COLUMN interes_porcentaje NUMERIC(6, 3)
  CONSTRAINT cotizacion_interes_porcentaje_valido CHECK (interes_porcentaje >= 0);
ALTER TABLE credito ADD COLUMN interes_porcentaje NUMERIC(6, 3)
  CONSTRAINT credito_interes_porcentaje_valido CHECK (interes_porcentaje >= 0);
ALTER TABLE venta ADD COLUMN interes_porcentaje NUMERIC(6, 3)
  CONSTRAINT venta_interes_porcentaje_valido CHECK (interes_porcentaje >= 0);

UPDATE cotizacion
   SET interes_porcentaje = ROUND(interes * 100.0 / subtotal, 3)
 WHERE metodo_pago = 'Crédito' AND subtotal > 0;

UPDATE credito cr
   SET interes_porcentaje = c.interes_porcentaje
  FROM cotizacion c
 WHERE c.id = cr.cotizacion_id AND c.interes_porcentaje IS NOT NULL;

UPDATE venta v
   SET interes_porcentaje = c.interes_porcentaje
  FROM cotizacion c
 WHERE c.id = v.cotizacion_id AND c.interes_porcentaje IS NOT NULL;
