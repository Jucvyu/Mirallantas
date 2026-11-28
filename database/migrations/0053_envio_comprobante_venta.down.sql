-- Revierte 0053.
DROP TRIGGER IF EXISTS venta_encola_comprobante ON venta;
DROP FUNCTION IF EXISTS encolar_comprobante_venta();
DROP TABLE IF EXISTS envio_comprobante;
