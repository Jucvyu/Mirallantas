-- =========================================================================
-- 0054 · Direcciones separadas por partes
--
-- La ubicación de clientes, despachos de pedidos y revisiones de reencauche
-- se guarda en campos independientes:
--   municipio · barrio · dirección (calle y número) · descripción adicional
-- La columna de dirección que ya existía sigue siendo la "dirección"; las
-- direcciones guardadas antes quedan intactas en ella (sin municipio ni
-- barrio, hasta que alguien las complete). Nada se pierde.
--
-- cotizacion.entrega_gratis guarda, al pedir, si el municipio de destino
-- tenía entrega gratis (NULL = no aplica: recoge en el local o pedido viejo).
-- =========================================================================

ALTER TABLE cliente
  ADD COLUMN municipio TEXT,
  ADD COLUMN barrio TEXT,
  ADD COLUMN direccion_detalle TEXT;

ALTER TABLE cotizacion
  ADD COLUMN municipio_entrega TEXT,
  ADD COLUMN barrio_entrega TEXT,
  ADD COLUMN detalle_entrega TEXT,
  ADD COLUMN entrega_gratis BOOLEAN;

ALTER TABLE reencauche
  ADD COLUMN municipio TEXT,
  ADD COLUMN barrio TEXT,
  ADD COLUMN direccion_detalle TEXT;
