-- =========================================================================
-- 0057 · Historial de estados y garantia de cada llanta reencauchada
--
--   · reencauche_llanta_historial guarda cada cambio de estado de la llanta
--     con su fecha (revisada, aceptada para enviar, en planta, lista, entregada,
--     rechazada en planta, no pagada). Lo llena un trigger, asi ningun cambio
--     queda sin registrar. Las llantas que ya existian se completan con las
--     fechas que ya se guardaban.
--   · reencauche_llanta.garantia_hasta: fecha maxima de garantia de la llanta.
--     La define el asesor al emitir la cotizacion del reencauche (en la
--     revision): un switch dice si la llanta tiene garantia y, si la tiene,
--     se escribe la fecha (por defecto, 6 meses despues). Sin garantia queda
--     vacia. Solo las llantas aptas llevan garantia.
-- =========================================================================

ALTER TABLE reencauche_llanta ADD COLUMN garantia_hasta DATE,
  ADD CONSTRAINT reencauche_llanta_garantia CHECK (garantia_hasta IS NULL OR resultado = 'Apta');

CREATE TABLE reencauche_llanta_historial (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  llanta_id  INTEGER NOT NULL REFERENCES reencauche_llanta (id) ON DELETE CASCADE,
  estado     TEXT NOT NULL,
  fecha      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX reencauche_llanta_historial_llanta ON reencauche_llanta_historial (llanta_id, fecha);

-- Cada cambio de estado queda en el historial
CREATE FUNCTION llanta_registrar_historial() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO reencauche_llanta_historial (llanta_id, estado) VALUES (NEW.id, 'Revisada: ' || NEW.resultado);
    IF NEW.estado IS NOT NULL THEN
      INSERT INTO reencauche_llanta_historial (llanta_id, estado) VALUES (NEW.id, NEW.estado);
    END IF;
  ELSIF NEW.estado IS DISTINCT FROM OLD.estado AND NEW.estado IS NOT NULL THEN
    INSERT INTO reencauche_llanta_historial (llanta_id, estado) VALUES (NEW.id, NEW.estado);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER reencauche_llanta_historial
  AFTER INSERT OR UPDATE OF estado ON reencauche_llanta
  FOR EACH ROW EXECUTE FUNCTION llanta_registrar_historial();

-- Historial de las llantas que ya existian, con las fechas que se guardaban
INSERT INTO reencauche_llanta_historial (llanta_id, estado, fecha)
SELECT l.id, e.estado, e.fecha
  FROM reencauche_llanta l
  JOIN reencauche r ON r.id = l.reencauche_id
 CROSS JOIN LATERAL (VALUES
   ('Revisada: ' || l.resultado, COALESCE(r.revisado_en, r.creado_en)),
   ('Por enviar', CASE WHEN l.estado IS NOT NULL THEN COALESCE(r.respondido_en, r.revisado_en) END),
   ('En planta', l.enviada_en::timestamptz),
   ('Lista para entregar', l.lista_en::timestamptz),
   ('Entregada', l.pago_fecha::timestamptz),
   ('Rechazada en planta', CASE WHEN l.estado = 'Rechazada en planta' THEN COALESCE(l.enviada_en::timestamptz, r.respondido_en) END),
   ('No pagada', l.no_pagada_en::timestamptz)
 ) AS e(estado, fecha)
 WHERE e.fecha IS NOT NULL;
