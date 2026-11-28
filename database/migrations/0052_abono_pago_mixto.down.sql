-- Revierte 0052. Los abonos mixtos quedan con el medio que más aportó.
UPDATE abono SET metodo_pago = CASE WHEN monto_transferencia > monto_efectivo THEN 'Transferencia' ELSE 'Efectivo' END
 WHERE metodo_pago = 'Mixto';
ALTER TABLE abono
  DROP CONSTRAINT IF EXISTS abono_desglose_cuadra,
  DROP COLUMN IF EXISTS monto_transferencia,
  DROP COLUMN IF EXISTS monto_efectivo;
DELETE FROM metodo_pago WHERE nombre = 'Mixto';
