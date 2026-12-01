-- Revierte 0056.
DELETE FROM correo_cliente WHERE tipo = 'credito-pagado';
ALTER TABLE correo_cliente DROP CONSTRAINT correo_cliente_tipo_check;
ALTER TABLE correo_cliente ADD CONSTRAINT correo_cliente_tipo_check CHECK (tipo IN (
  'cotizacion-recibida', 'cotizacion-emitida',
  'pago-subido', 'pago-aprobado', 'pago-rechazado',
  'credito-solicitado', 'credito-aprobado', 'credito-rechazado', 'credito-por-vencer',
  'abono-registrado', 'abono-confirmado', 'abono-rechazado'));
