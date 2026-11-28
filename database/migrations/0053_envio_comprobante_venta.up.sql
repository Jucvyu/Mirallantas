-- =========================================================================
-- 0053 · Envío automático del comprobante de venta
--
-- Cuando una venta queda "Completada" (registrada y pagada), la base deja
-- en cola el envío de su comprobante. Como la fila nace en la misma
-- transacción que la venta, solo existe si la venta se guardó de verdad; el
-- correo lo manda después la API (fuera de la transacción), así un fallo
-- del correo nunca deshace ni duplica la venta. Hay una sola fila por
-- venta: aunque la venta cambie después, el comprobante no se reenvía solo.
--
--   estado      Pendiente -> Enviado | Sin correo | Fallido (tras 5 intentos)
--   intentos    cuántas veces se intentó; entre uno y otro se espera más
--   ultimo_error  motivo técnico del último fallo (para soporte)
-- Las ventas que ya existían no se envían, ni las de fecha de hace más de 3
-- días (p. ej. al restaurar un respaldo).
-- =========================================================================

CREATE TABLE envio_comprobante (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venta_id         INTEGER NOT NULL UNIQUE REFERENCES venta (id) ON DELETE CASCADE,
  estado           TEXT NOT NULL DEFAULT 'Pendiente'
                   CHECK (estado IN ('Pendiente', 'Enviado', 'Sin correo', 'Fallido')),
  correo           TEXT,
  intentos         INTEGER NOT NULL DEFAULT 0,
  ultimo_error     TEXT,
  proximo_intento  TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  enviado_en       TIMESTAMPTZ
);
CREATE INDEX envio_comprobante_pendientes_idx ON envio_comprobante (proximo_intento) WHERE estado = 'Pendiente';

CREATE FUNCTION encolar_comprobante_venta() RETURNS TRIGGER AS $$
BEGIN
  -- Solo ventas recientes: así cargar datos viejos (un respaldo, datos de
  -- prueba) no le escribe a todos los clientes por ventas de hace meses
  IF NEW.estado = 'Completada' AND NEW.total > 0 AND NEW.fecha >= CURRENT_DATE - 3
     AND (TG_OP = 'INSERT' OR OLD.estado IS DISTINCT FROM 'Completada' OR OLD.total = 0) THEN
    INSERT INTO envio_comprobante (venta_id) VALUES (NEW.id) ON CONFLICT (venta_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER venta_encola_comprobante
  AFTER INSERT OR UPDATE OF estado, total ON venta
  FOR EACH ROW EXECUTE FUNCTION encolar_comprobante_venta();
