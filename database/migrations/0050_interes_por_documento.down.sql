-- Revierte 0050.
ALTER TABLE venta DROP COLUMN IF EXISTS interes_porcentaje;
ALTER TABLE credito DROP COLUMN IF EXISTS interes_porcentaje;
ALTER TABLE cotizacion DROP COLUMN IF EXISTS interes_porcentaje;
