-- Revierte 0055.
ALTER TABLE credito DROP COLUMN IF EXISTS aviso_por_vencer_en;
DROP TABLE IF EXISTS correo_cliente;
