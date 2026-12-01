-- =========================================================================
-- 0055 · Correos al cliente
--
-- Cada paso importante de una cotizacion, un pago, un credito o un abono le
-- llega al cliente por correo (ademas del aviso en su portal):
--
--   cotizacion-recibida   se proceso su cotizacion (con el detalle)
--   cotizacion-emitida    ya tiene precio (con el detalle y el total)
--   pago-subido           su pago quedo en la pagina, pendiente de verificar
--   pago-aprobado / pago-rechazado
--   credito-solicitado    se recibio su solicitud de credito
--   credito-aprobado / credito-rechazado
--   credito-por-vencer    su credito vence en pocos dias
--   abono-registrado      su abono quedo pendiente de verificar
--   abono-confirmado / abono-rechazado
--
-- Igual que el comprobante de venta (0053), el correo se pone en cola dentro
-- de la misma transaccion del cambio y la API lo envia despues: un fallo del
-- correo nunca deshace el cambio, y cada envio se reintenta con esperas
-- crecientes. `clave` evita mandar dos veces el mismo aviso.
-- =========================================================================

CREATE TABLE correo_cliente (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id       INTEGER NOT NULL REFERENCES cliente (id) ON DELETE CASCADE,
  tipo             TEXT NOT NULL CHECK (tipo IN (
                     'cotizacion-recibida', 'cotizacion-emitida',
                     'pago-subido', 'pago-aprobado', 'pago-rechazado',
                     'credito-solicitado', 'credito-aprobado', 'credito-rechazado', 'credito-por-vencer',
                     'abono-registrado', 'abono-confirmado', 'abono-rechazado')),
  -- Numero del documento (PED-…, SLC-…, CRE-…, ABO-…)
  referencia       TEXT NOT NULL,
  -- Datos del momento (monto, medio, motivo…) que no se pueden volver a leer despues
  datos            JSONB NOT NULL DEFAULT '{}'::jsonb,
  clave            TEXT UNIQUE,
  estado           TEXT NOT NULL DEFAULT 'Pendiente'
                   CHECK (estado IN ('Pendiente', 'Enviado', 'Sin correo', 'Fallido')),
  correo           TEXT,
  intentos         INTEGER NOT NULL DEFAULT 0,
  ultimo_error     TEXT,
  proximo_intento  TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  enviado_en       TIMESTAMPTZ
);
CREATE INDEX correo_cliente_pendientes_idx ON correo_cliente (proximo_intento) WHERE estado = 'Pendiente';

-- Aviso de credito pronto a vencer: una sola vez por credito
ALTER TABLE credito ADD COLUMN aviso_por_vencer_en DATE;
