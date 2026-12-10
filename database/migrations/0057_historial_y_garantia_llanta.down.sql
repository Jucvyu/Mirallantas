-- Revierte 0057.
DROP TRIGGER IF EXISTS reencauche_llanta_historial ON reencauche_llanta;
DROP FUNCTION IF EXISTS llanta_registrar_historial();
DROP TABLE IF EXISTS reencauche_llanta_historial;
ALTER TABLE reencauche_llanta DROP CONSTRAINT IF EXISTS reencauche_llanta_garantia;
ALTER TABLE reencauche_llanta DROP COLUMN IF EXISTS garantia_hasta;
