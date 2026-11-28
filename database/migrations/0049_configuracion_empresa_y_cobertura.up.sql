-- =========================================================================
-- 0049 · Configuración central de la empresa
--
--   · empresa: se completan los datos que imprimen los PDF (departamento,
--     WhatsApp e información adicional de contacto). `ciudad` sigue siendo
--     el municipio de la sede. Como el administrador puede ir llenándolos
--     poco a poco, solo el nombre es obligatorio (lo que falte no se imprime).
--   · configuracion: parámetros del negocio que cambia el administrador.
--     Por ahora, el porcentaje de interés de los créditos nuevos (3,3 %, el
--     que traía el sistema fijo en el código).
--   · municipio: municipios de destino de los pedidos y si la empresa los
--     cubre con entrega gratis. Se cargan los 10 del Valle de Aburrá con
--     entrega gratis (el aviso de cobertura dice que el flete corre por
--     cuenta del cliente fuera del Valle de Aburrá); el administrador puede
--     cambiarlos, desactivarlos o agregar otros.
-- =========================================================================

ALTER TABLE empresa
  ADD COLUMN departamento TEXT,
  ADD COLUMN whatsapp TEXT,
  ADD COLUMN info_adicional TEXT,
  ALTER COLUMN razon_social DROP NOT NULL,
  ALTER COLUMN nit DROP NOT NULL,
  ALTER COLUMN direccion DROP NOT NULL,
  ALTER COLUMN telefono DROP NOT NULL,
  ALTER COLUMN correo DROP NOT NULL;

CREATE TABLE configuracion (
  id                         SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  interes_credito_porcentaje NUMERIC(6, 3) NOT NULL DEFAULT 3.3
                             CONSTRAINT configuracion_interes_no_negativo
                             CHECK (interes_credito_porcentaje >= 0 AND interes_credito_porcentaje <= 100),
  actualizado_en             TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_por            INTEGER REFERENCES usuario (id) ON DELETE SET NULL
);
INSERT INTO configuracion (id) VALUES (1);

CREATE TABLE municipio (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre         TEXT NOT NULL,
  departamento   TEXT NOT NULL DEFAULT 'Antioquia',
  entrega_gratis BOOLEAN NOT NULL DEFAULT FALSE,
  activo         BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT municipio_nombre_no_vacio CHECK (btrim(nombre) <> '')
);
CREATE UNIQUE INDEX municipio_nombre_unico ON municipio (lower(nombre), lower(departamento));

INSERT INTO municipio (nombre, entrega_gratis) VALUES
  ('Medellín', TRUE), ('Bello', TRUE), ('Itagüí', TRUE), ('Envigado', TRUE), ('Sabaneta', TRUE),
  ('La Estrella', TRUE), ('Caldas', TRUE), ('Copacabana', TRUE), ('Girardota', TRUE), ('Barbosa', TRUE);
