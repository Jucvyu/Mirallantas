-- Revierte 0051. Un crédito anulado con saldo volvería a contar como
-- abierto: si el cliente ya tiene otro, el índice no se podría crear, así
-- que los anulados quedan en saldo 0 antes de restaurarlo.
UPDATE credito SET saldo_pendiente = 0 WHERE anulado_en IS NOT NULL;
DROP INDEX credito_un_abierto_por_cliente;
CREATE UNIQUE INDEX credito_un_abierto_por_cliente ON credito (cliente_id) WHERE saldo_pendiente > 0;
ALTER TABLE credito DROP COLUMN IF EXISTS anulado_en;
ALTER TABLE venta
  DROP CONSTRAINT IF EXISTS venta_anulacion_coherente,
  DROP COLUMN IF EXISTS motivo_anulacion,
  DROP COLUMN IF EXISTS anulada_por,
  DROP COLUMN IF EXISTS anulada_en;
