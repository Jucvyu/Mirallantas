-- =========================================================================
-- 0052 · Abonos con pago mixto (efectivo + transferencia)
--
-- Un abono puede pagarse con dos medios en la misma operación. Se guarda
-- cuánto entró por cada uno; el medio del abono queda como "Mixto" (inactivo
-- en la lista de medios: no se elige suelto, solo nace de un pago mixto).
-- Los abonos de antes no tienen el desglose: todo su monto es de su medio.
-- =========================================================================

INSERT INTO metodo_pago (nombre, orden, tipo, activo)
VALUES ('Mixto', 5, 'medio', FALSE)
ON CONFLICT (nombre) DO NOTHING;

ALTER TABLE abono
  ADD COLUMN monto_efectivo BIGINT CONSTRAINT abono_efectivo_no_negativo CHECK (monto_efectivo >= 0),
  ADD COLUMN monto_transferencia BIGINT CONSTRAINT abono_transferencia_no_negativo CHECK (monto_transferencia >= 0),
  ADD CONSTRAINT abono_desglose_cuadra CHECK (
    (monto_efectivo IS NULL AND monto_transferencia IS NULL)
    OR (monto_efectivo IS NOT NULL AND monto_transferencia IS NOT NULL
        AND monto_efectivo + monto_transferencia = monto)
  );
