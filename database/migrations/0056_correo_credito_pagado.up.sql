-- =========================================================================
-- 0056 · Aviso de credito pagado
--
-- Cuando un credito queda pagado en su totalidad (saldo en cero), el
-- cliente recibe un aviso en su portal y un correo: ya pago todo y puede
-- solicitar otro credito.
-- =========================================================================

ALTER TABLE correo_cliente DROP CONSTRAINT correo_cliente_tipo_check;
ALTER TABLE correo_cliente ADD CONSTRAINT correo_cliente_tipo_check CHECK (tipo IN (
  'cotizacion-recibida', 'cotizacion-emitida',
  'pago-subido', 'pago-aprobado', 'pago-rechazado',
  'credito-solicitado', 'credito-aprobado', 'credito-rechazado', 'credito-por-vencer', 'credito-pagado',
  'abono-registrado', 'abono-confirmado', 'abono-rechazado'));
