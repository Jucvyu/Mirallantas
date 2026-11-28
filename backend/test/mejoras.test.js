import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { aceptar, cotizacionEmitida, PNG, solicitud } from './comercial.js';
import { levantarEntorno } from './entorno.js';

/**
 * Pruebas de las mejoras comerciales: configuración central (empresa,
 * interés y cobertura), domingos bloqueados, ventas que no se editan sino
 * que se anulan, comprobante por correo, abonos mixtos y direcciones por
 * partes.
 */

let e;
let bandeja;
let procesarEnvios;
const t = {};

before(async () => {
  e = await levantarEntorno();
  ({ bandejaDesarrollo: bandeja } = await import('../src/utils/correo.js'));
  ({ procesarEnvios } = await import('../src/utils/envioComprobantes.js'));
  t.admin = await e.iniciarSesion('admin@mirallantas.com');
  t.asesor = await e.iniciarSesion('ana.rios@mirallantas.com');
  t.luis = await e.iniciarSesion('lfmora@yahoo.com');
  t.maria = await e.iniciarSesion('maria@gmail.com');
});

after(async () => {
  await e?.cerrar();
});

const post = (ruta, cuerpo, token = t.admin) => e.api(ruta, { metodo: 'POST', token, cuerpo });
const put = (ruta, cuerpo, token = t.admin) => e.api(ruta, { metodo: 'PUT', token, cuerpo });
const patch = (ruta, cuerpo, token = t.admin) => e.api(ruta, { metodo: 'PATCH', token, cuerpo });
const obtener = async (ruta, token = t.admin) => (await e.api(ruta, { token })).cuerpo.datos;
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

/** El próximo domingo, al menos `desde` días adelante. */
function proximoDomingo(desde = 1) {
  for (let d = desde; ; d += 1) {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + d * 86_400_000));
    if (new Date(`${f}T00:00:00Z`).getUTCDay() === 0) return f;
  }
}

const saldarCreditos = (correo) =>
  e.db.query(`UPDATE credito SET saldo_pendiente = 0 WHERE cliente_id = (SELECT id FROM cliente WHERE correo = $1)`, [correo]);

// ---------------------------------------------------------------------------

describe('Configuración central', () => {
  test('la parte pública no pide sesión y trae WhatsApp, cobertura e interés', async () => {
    const r = await e.api('/configuracion/publica');
    assert.equal(r.estado, 200);
    const { municipios, interesCreditoPorcentaje } = r.cuerpo.datos;
    assert.equal(interesCreditoPorcentaje, 3.3);
    assert.ok(municipios.find((m) => m.nombre === 'Medellín')?.entregaGratis);
  });

  test('solo el Administrador la cambia', async () => {
    assert.equal((await e.api('/configuracion', { token: t.asesor })).estado, 403);
    assert.equal((await put('/configuracion/interes', { interesCreditoPorcentaje: 4 }, t.asesor)).estado, 403);
    assert.equal((await e.api('/configuracion', { token: t.admin })).estado, 200);
  });

  test('el interés se valida: número, no negativo', async () => {
    assert.equal((await put('/configuracion/interes', { interesCreditoPorcentaje: -1 })).estado, 422);
    assert.equal((await put('/configuracion/interes', { interesCreditoPorcentaje: 'abc' })).estado, 422);
  });

  test('los datos de la empresa se guardan y validan', async () => {
    const malo = await put('/configuracion/empresa', { nombre: 'MiraLlantas', correo: 'no-es-correo' });
    assert.equal(malo.estado, 422);
    const r = await put('/configuracion/empresa', {
      nombre: 'MiraLlantas',
      razonSocial: 'Comercializadora Mirallantas',
      nit: '900123456-7',
      direccion: 'Calle 34 #81-27',
      municipio: 'Medellín',
      departamento: 'Antioquia',
      telefono: '3108976943',
      whatsapp: '3108976943',
      correo: 'contabilidadmirallantas@gmail.com',
      infoAdicional: 'Lunes a sábado, 7 a. m. a 5 p. m.',
    });
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.datos.departamento, 'Antioquia');
    assert.equal((await e.api('/configuracion/publica')).cuerpo.datos.empresa.whatsapp, '3108976943');
  });

  test('municipios: se agregan, no se repiten (sin importar tildes de mayúsculas) y se cambian', async () => {
    const r = await post('/configuracion/municipios', { nombre: 'Rionegro', entregaGratis: false });
    assert.equal(r.estado, 201);
    assert.equal((await post('/configuracion/municipios', { nombre: 'rionegro' })).estado, 409);
    const cambio = await patch(`/configuracion/municipios/${r.cuerpo.datos.id}`, { entregaGratis: true });
    assert.equal(cambio.cuerpo.datos.entregaGratis, true);
    assert.equal((await e.api(`/configuracion/municipios/${r.cuerpo.datos.id}`, { metodo: 'DELETE', token: t.admin })).estado, 204);
  });
});

describe('Interés configurable de los créditos', () => {
  test('la cotización a crédito usa el porcentaje vigente y lo guarda; cambiarlo no toca las anteriores', async () => {
    await saldarCreditos('lfmora@yahoo.com');
    assert.equal((await put('/configuracion/interes', { interesCreditoPorcentaje: 5 })).estado, 200);
    const numero = await cotizacionEmitida(e, { token: t.luis, tokenAsesor: t.admin, lineas: [{ tipo: 'producto', productoId: 1, cantidad: 1 }] });
    assert.equal((await aceptar(e, t.luis, numero, { metodoPago: 'Crédito', plazoDias: 30 })).estado, 200);
    const c = await obtener(`/cotizaciones/${numero}`);
    assert.equal(c.interesPorcentaje, 5);
    assert.equal(c.interes, Math.round((c.subtotal * 5) / 100));

    assert.equal((await put('/configuracion/interes', { interesCreditoPorcentaje: 3.3 })).estado, 200);
    const despues = await obtener(`/cotizaciones/${numero}`);
    assert.equal(despues.interesPorcentaje, 5, 'la ya aceptada conserva su porcentaje');
    assert.equal(despues.interes, c.interes);

    // Al aprobar, el crédito guarda el mismo porcentaje de su cotización
    const solicitudCredito = (await e.api(`/solicitudes-credito?q=${numero}`, { token: t.admin })).cuerpo.datos[0].numero;
    assert.equal((await patch(`/solicitudes-credito/${solicitudCredito}`, { estado: 'Aprobada' })).estado, 200);
    const { rows } = await e.db.query(
      'SELECT cr.interes_porcentaje FROM credito cr JOIN cotizacion c ON c.id = cr.cotizacion_id WHERE c.numero = $1',
      [numero],
    );
    assert.equal(Number(rows[0].interes_porcentaje), 5);
  });
});

describe('Cobertura de entrega por municipio', () => {
  test('dentro del Valle de Aburrá la entrega es gratis; fuera, el flete es del cliente', async () => {
    const gratis = await post('/cotizaciones', solicitud([{ tipo: 'producto', productoId: 1, cantidad: 1 }], { municipioEntrega: 'bello', barrioEntrega: 'Niquía', detalleEntrega: 'Bodega azul' }), t.maria);
    assert.equal(gratis.estado, 201, JSON.stringify(gratis.cuerpo));
    const g = await obtener(`/cotizaciones/${gratis.cuerpo.datos.numero}`);
    assert.equal(g.municipioEntrega, 'Bello', 'queda con el nombre oficial');
    assert.equal(g.entregaGratis, true);
    assert.equal(g.barrioEntrega, 'Niquía');
    assert.equal(g.detalleEntrega, 'Bodega azul');

    const fuera = await post('/cotizaciones', solicitud([{ tipo: 'producto', productoId: 1, cantidad: 1 }], { municipioEntrega: 'Pereira' }), t.maria);
    assert.equal((await obtener(`/cotizaciones/${fuera.cuerpo.datos.numero}`)).entregaGratis, false);
  });

  test('un despacho sin municipio no se registra', async () => {
    const r = await post('/cotizaciones', { direccionEntrega: 'Cl 1 #2-3', lineas: [{ tipo: 'producto', productoId: 1, cantidad: 1 }] }, t.maria);
    assert.equal(r.estado, 422);
  });
});

describe('Domingos', () => {
  test('no se pide un pedido para un domingo', async () => {
    const r = await post('/cotizaciones', solicitud([{ tipo: 'producto', productoId: 1, cantidad: 1 }], { fechaRequerida: proximoDomingo() }), t.maria);
    assert.equal(r.estado, 422);
    assert.match(JSON.stringify(r.cuerpo), /domingos/);
  });

  test('ni una revisión de reencauche', async () => {
    const { rows } = await e.db.query('SELECT id FROM tipo_vehiculo ORDER BY id LIMIT 1');
    const banda = await post('/bandas', {
      nombre: 'Banda domingo',
      diseno: 'Tracción',
      tipoVehiculoId: rows[0].id,
      anchoMm: 220,
      profundidadMm: 16,
      medidas: ['295/80R22.5'],
      precio: 300000,
    });
    assert.equal(banda.estado, 201, JSON.stringify(banda.cuerpo));
    const r = await post(
      '/portal/reencauches',
      { bandaId: banda.cuerpo.id ?? banda.cuerpo.datos.id, medida: '295/80R22.5', cantidad: 1, lugar: 'Local', fechaPreferida: proximoDomingo(2) },
      t.luis,
    );
    assert.equal(r.estado, 422);
    assert.match(JSON.stringify(r.cuerpo), /domingos/);
  });
});

describe('Ventas: comprobante por correo, sin edición y con anulación', () => {
  test('la venta directa nace completada y su comprobante sale una sola vez por correo', async () => {
    const clienteId = (await e.db.query("SELECT id FROM cliente WHERE correo = 'maria@gmail.com'")).rows[0].id;
    const r = await post('/ventas', { clienteId, fecha: hoy(), metodoPago: 'Contado', total: 350000 });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.datos.estado, 'Completada');
    t.venta = r.cuerpo.datos.numero;

    const antes = bandeja.length;
    await procesarEnvios();
    await procesarEnvios();
    const enviados = bandeja.slice(antes).filter((c) => c.asunto.includes(t.venta));
    assert.equal(enviados.length, 1, 'un solo correo por venta');
    assert.deepEqual(enviados[0].adjuntos, [`Comprobante-${t.venta}.pdf`]);
    assert.equal((await obtener(`/ventas/${t.venta}`)).envioComprobante, 'Enviado');
  });

  test('un cliente sin correo: la venta queda y el envío se marca "Sin correo" (con aviso en su portal)', async () => {
    const { rows } = await e.db.query(
      `INSERT INTO cliente (tipo_documento, numero_documento, nombre_completo) VALUES ('CC', '70111222', 'Cliente Sin Correo') RETURNING id`,
    );
    const r = await post('/ventas', { clienteId: rows[0].id, fecha: hoy(), metodoPago: 'Contado', total: 120000 });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    await procesarEnvios();
    const v = await obtener(`/ventas/${r.cuerpo.datos.numero}`);
    assert.equal(v.estado, 'Completada');
    assert.equal(v.envioComprobante, 'Sin correo');
    const avisos = await e.db.query('SELECT titulo FROM notificacion WHERE cliente_id = $1', [rows[0].id]);
    assert.ok(avisos.rows.some((a) => a.titulo.includes(r.cuerpo.datos.numero)));
  });

  test('una venta con fecha vieja (datos cargados o un respaldo) no se envía por correo', async () => {
    const { rows } = await e.db.query("SELECT id FROM cliente WHERE correo = 'maria@gmail.com'");
    const hace10 = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() - 10 * 86_400_000));
    const r = await post('/ventas', { clienteId: rows[0].id, fecha: hace10, metodoPago: 'Contado', total: 90000 });
    assert.equal(r.estado, 201);
    assert.equal(r.cuerpo.datos.envioComprobante, null);
  });

  test('el PDF del comprobante se genera', async () => {
    const r = await e.api(`/ventas/${t.venta}/pdf`, { token: t.admin });
    assert.equal(r.estado, 200);
    assert.match(r.tipo ?? '', /application\/pdf/);
  });

  test('una venta no se edita', async () => {
    const r = await patch(`/ventas/${t.venta}`, { proveedorId: 1 });
    assert.equal(r.estado, 405);
  });

  test('anular exige el motivo y queda trazado; no se anula dos veces', async () => {
    assert.equal((await post(`/ventas/${t.venta}/anular`, {})).estado, 422);
    assert.equal((await post(`/ventas/${t.venta}/anular`, { motivo: 'corto' })).estado, 422);
    assert.equal((await post(`/ventas/${t.venta}/anular`, { motivo: 'Valor mal digitado' }, t.maria)).estado, 403);

    const r = await post(`/ventas/${t.venta}/anular`, { motivo: 'Valor mal digitado en caja' });
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    const v = r.cuerpo.datos;
    assert.equal(v.estado, 'Anulada');
    assert.equal(v.motivoAnulacion, 'Valor mal digitado en caja');
    assert.ok(v.anuladaEn);
    assert.equal(v.anuladaPor, 'Carlos Mendoza');
    assert.equal(v.total, 350000, 'la información original se conserva');
    assert.equal((await post(`/ventas/${t.venta}/anular`, { motivo: 'Valor mal digitado en caja' })).estado, 422);
  });

  test('anular la venta de un crédito anula el crédito: ya no recibe abonos ni bloquea otro crédito', async () => {
    await saldarCreditos('lfmora@yahoo.com');
    const creada = await post('/solicitudes-credito', { monto: 100000, plazoDias: 30 }, t.luis);
    assert.equal((await patch(`/solicitudes-credito/${creada.cuerpo.datos.numero}`, { estado: 'Aprobada' })).estado, 200);
    const factura = (await obtener('/abonos/facturas')).find((f) => f.saldoPendiente === 103300);
    assert.ok(factura);
    const pendiente = await post(`/creditos/${factura.credito}/abonos`, { monto: 30000, medioPago: 'Efectivo' }, t.luis);
    assert.equal(pendiente.estado, 201);

    assert.equal((await post(`/ventas/${factura.numero}/anular`, { motivo: 'Crédito registrado por error' })).estado, 200);
    assert.ok(!(await obtener('/abonos/facturas')).some((f) => f.numero === factura.numero), 'ya no admite abonos');
    const abono = (await obtener(`/abonos?q=${pendiente.cuerpo.datos.numero}`))[0];
    assert.equal(abono.estado, 'Rechazado', 'el abono por revisar se rechaza');
    assert.equal((await post('/abonos', { factura: factura.numero, monto: 30000, medioPago: 'Efectivo' })).estado, 422);
    // El cliente puede pedir otro crédito: el anulado no cuenta como abierto
    assert.equal((await post('/solicitudes-credito', { monto: 50000, plazoDias: 30 }, t.luis)).estado, 201);
  });
});

describe('Abonos mixtos y comprobante opcional', () => {
  test('preparar una factura con saldo', async () => {
    await saldarCreditos('lfmora@yahoo.com');
    await e.db.query("UPDATE solicitud_credito SET estado = 'Rechazada' WHERE estado = 'Pendiente'");
    const creada = await post('/solicitudes-credito', { monto: 500000, plazoDias: 30 }, t.luis);
    assert.equal((await patch(`/solicitudes-credito/${creada.cuerpo.datos.numero}`, { estado: 'Aprobada' })).estado, 200);
    t.factura = (await obtener('/abonos/facturas')).find((f) => f.saldoPendiente === 516500);
    assert.ok(t.factura);
  });

  test('las partes deben sumar el total y no ser negativas', async () => {
    const base = { factura: t.factura.numero, medioPago: 'Mixto' };
    assert.equal((await post('/abonos', { ...base, monto: 250000, montoEfectivo: 100000, montoTransferencia: 100000 })).estado, 422);
    assert.equal((await post('/abonos', { ...base, monto: 250000, montoEfectivo: -50000, montoTransferencia: 300000 })).estado, 422);
    assert.equal((await post('/abonos', { ...base, monto: 250000 })).estado, 422);
  });

  test('no supera el saldo de la factura', async () => {
    const r = await post('/abonos', { factura: t.factura.numero, medioPago: 'Mixto', monto: 600000, montoEfectivo: 300000, montoTransferencia: 300000 });
    assert.equal(r.estado, 422);
  });

  test('queda con el desglose y su comprobante opcional', async () => {
    const r = await post('/abonos', {
      factura: t.factura.numero,
      medioPago: 'Mixto',
      monto: 250000,
      montoEfectivo: 100000,
      montoTransferencia: 150000,
      comprobante: PNG,
    });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.datos.medioPago, 'Mixto');
    assert.equal(r.cuerpo.datos.montoEfectivo, 100000);
    assert.equal(r.cuerpo.datos.montoTransferencia, 150000);
    assert.ok(r.cuerpo.datos.comprobanteUrl);
    assert.equal(r.cuerpo.datos.saldoCredito, 266500);
  });

  test('una transferencia sin comprobante también se registra (el comprobante es opcional)', async () => {
    const r = await post('/abonos', { factura: t.factura.numero, medioPago: 'Transferencia', monto: 50000 });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.datos.comprobanteUrl, null);
  });
});

describe('Direcciones por partes', () => {
  test('el perfil del cliente guarda municipio, barrio, dirección y descripción', async () => {
    const yo = (await e.api('/auth/yo', { token: t.maria })).cuerpo.usuario;
    const r = await put(
      '/auth/yo',
      {
        nombre: yo.nombre,
        tipoDocumento: yo.tipoDocumento,
        numeroDocumento: yo.numeroDocumento,
        correo: yo.correo,
        telefono: yo.telefono,
        foto: yo.foto,
        municipio: 'Medellín',
        barrio: 'Belén',
        direccion: 'Calle 30 # 76-25',
        direccionDetalle: 'Local al lado de la estación de gasolina',
      },
      t.maria,
    );
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    const despues = (await e.api('/auth/yo', { token: t.maria })).cuerpo.usuario;
    assert.equal(despues.municipio, 'Medellín');
    assert.equal(despues.barrio, 'Belén');
    assert.equal(despues.direccion, 'Calle 30 # 76-25');
    assert.equal(despues.direccionDetalle, 'Local al lado de la estación de gasolina');
  });
});
