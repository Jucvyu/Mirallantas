-- =========================================================================
-- 0051 · Anulación controlada de ventas
--
-- Una venta ya no se edita: si tiene un error, se anula. La anulación no
-- borra nada: guarda quién la anuló, cuándo y por qué, y la venta queda en
-- el historial como "Anulada" (los reportes ya no la cuentan).
--
-- Si la venta era a crédito, su crédito queda anulado: deja de recibir
-- abonos y de contar como deuda abierta del cliente (el saldo que tenía se
-- conserva como dato histórico). Por eso el índice "un crédito abierto por
-- cliente" ya no cuenta los anulados.
-- =========================================================================

ALTER TABLE venta
  ADD COLUMN anulada_en TIMESTAMPTZ,
  ADD COLUMN anulada_por INTEGER REFERENCES usuario (id) ON DELETE SET NULL,
  ADD COLUMN motivo_anulacion TEXT,
  ADD CONSTRAINT venta_anulacion_coherente CHECK (anulada_en IS NULL OR estado = 'Anulada');

ALTER TABLE credito ADD COLUMN anulado_en TIMESTAMPTZ;

DROP INDEX credito_un_abierto_por_cliente;
CREATE UNIQUE INDEX credito_un_abierto_por_cliente ON credito (cliente_id)
  WHERE saldo_pendiente > 0 AND anulado_en IS NULL;
