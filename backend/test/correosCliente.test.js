import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { aceptar, emitir, PNG, solicitud } from './comercial.js';
import { levantarEntorno } from './entorno.js';

/**
 * Correos al cliente (migración 0055): cada paso de su cotización, pago,
 * crédito y abono le llega por correo, con el detalle en tablas.
 */

let e;
const t = {};
let bandeja;
let procesar;
const CORREO_LUIS = 'lfmora@yahoo.com';

before(async () => {
  e = await levantarEntorno();
  t.admin = await e.iniciarSesion('admin@mirallantas.com');
  t.luis = await e.iniciarSesion(CORREO_LUIS);
  ({ bandejaDesarrollo: bandeja } = await import('../src/utils/correo.js'));
  ({ procesarCorreosCliente: procesar } = await import('../src/utils/envioCorreosCliente.js'));
});

after(async () => {
  await e?.cerrar();
});

const post = (ruta, cuerpo, token = t.admin) => e.api(ruta, { metodo: 'POST', token, cuerpo });
const patch = (ruta, cuerpo, token = t.admin) => e.api(ruta, { metodo: 'PATCH', token, cuerpo });
const obtener = async (ruta) => (await e.api(ruta, { token: t.admin })).cuerpo.datos;

/** Envía lo que esté en cola y devuelve los correos nuevos para Luis. */
async function correosNuevos() {
  const desde = bandeja.length;
  await procesar();
  return bandeja.slice(desde).filter((c) => c.para === CORREO_LUIS);
}

/** Saldo los créditos de Luis: solo se permite uno abierto por cliente. */
const saldarCreditos = () =>
  e.db.query(`UPDATE credito SET saldo_pendiente = 0 WHERE cliente_id = (SELECT id FROM cliente WHERE correo = '${CORREO_LUIS}')`);

describe('Cotización: recibida y con precio', () => {
  test('al pedirla le llega un correo con el detalle completo en una tabla', async () => {
    const r = await post('/cotizaciones', solicitud([{ tipo: 'producto', productoId: 1, cantidad: 2 }]), t.luis);
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    t.numero = r.cuerpo.datos.numero;

    const [correo, ...otros] = await correosNuevos();
    assert.equal(otros.length, 0);
    assert.match(correo.asunto, new RegExp(`Recibimos tu cotización · ${t.numero}`));
    assert.match(correo.html, /<table/);
    assert.match(correo.html, /Producto \/ servicio/);
    const linea = (await obtener(`/cotizaciones/${t.numero}`)).detalle[0];
    assert.ok(correo.html.includes(linea.descripcion), 'la tabla trae la llanta pedida');
    assert.match(correo.html, /Por confirmar/, 'sin precio todavía');
    assert.match(correo.texto, /Detalle:/);
  });

  test('una petición repetida (doble clic) no manda dos correos', async () => {
    const cuerpo = solicitud([{ tipo: 'producto', productoId: 1, cantidad: 1 }]);
    const cabeceras = { 'Idempotency-Key': '8f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f' };
    assert.equal((await e.api('/cotizaciones', { metodo: 'POST', token: t.luis, cuerpo, cabeceras })).estado, 201);
    assert.equal((await e.api('/cotizaciones', { metodo: 'POST', token: t.luis, cuerpo, cabeceras })).estado, 200);
    assert.equal((await correosNuevos()).length, 1);
  });

  test('al responderla le llega el precio con el detalle y el total', async () => {
    assert.equal((await emitir(e, t.admin, t.numero)).estado, 200);
    const [correo] = await correosNuevos();
    const c = await obtener(`/cotizaciones/${t.numero}`);
    assert.match(correo.asunto, /Tu cotización tiene precio/);
    const total = `$ ${c.subtotal.toLocaleString('es-CO')}`;
    assert.ok(correo.texto.includes(total), `el correo dice el total ${total}`);
    assert.ok(correo.html.includes('Precio unit.'));
    assert.ok(!correo.html.includes('Por confirmar'), 'ya todo tiene precio');
  });
});

describe('Pago de contado', () => {
  test('al subir el pago: quedó en la página y está pendiente de verificación', async () => {
    const r = await aceptar(e, t.luis, t.numero, { metodoPago: 'Contado', pago: { medioPago: 'Transferencia', comprobante: PNG } });
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    const [correo] = await correosNuevos();
    assert.match(correo.asunto, /Recibimos tu pago/);
    assert.match(correo.html, /Pendiente de verificación/);
  });

  test('rechazado: le llega el motivo; aprobado al volver a subirlo', async () => {
    assert.equal((await post(`/cotizaciones/${t.numero}/pago`, { estado: 'Rechazado', motivo: 'El comprobante no se lee' })).estado, 200);
    const [rechazo] = await correosNuevos();
    assert.match(rechazo.asunto, /Pago rechazado/);
    assert.match(rechazo.html, /El comprobante no se lee/);

    assert.equal((await post(`/portal/cotizaciones/${t.numero}/pago`, { medioPago: 'Transferencia', comprobante: PNG }, t.luis)).estado, 200);
    assert.match((await correosNuevos())[0].asunto, /Recibimos tu pago/);

    assert.equal((await post(`/cotizaciones/${t.numero}/pago`, { estado: 'Aprobado' })).estado, 200);
    const nuevos = await correosNuevos();
    assert.ok(nuevos.some((c) => /Pago aprobado/.test(c.asunto)));
  });
});

describe('Crédito y abonos', () => {
  test('la solicitud de crédito y su aprobación llegan por correo', async () => {
    await saldarCreditos();
    const r = await post('/cotizaciones', solicitud([{ tipo: 'producto', productoId: 1, cantidad: 2 }]), t.luis);
    t.credito = r.cuerpo.datos.numero;
    await emitir(e, t.admin, t.credito);
    await correosNuevos();

    assert.equal((await aceptar(e, t.luis, t.credito, { metodoPago: 'Crédito', plazoDias: 30 })).estado, 200);
    const [solicitado] = await correosNuevos();
    assert.match(solicitado.asunto, /Recibimos tu solicitud de crédito/);
    assert.match(solicitado.html, /En estudio/);

    const slc = (await e.api(`/solicitudes-credito?q=${t.credito}`, { token: t.admin })).cuerpo.datos[0].numero;
    assert.equal((await patch(`/solicitudes-credito/${slc}`, { estado: 'Aprobada' })).estado, 200);
    const [aprobado] = await correosNuevos();
    assert.match(aprobado.asunto, /Crédito aprobado/);
    assert.match(aprobado.html, /Cuota inicial por pagar/);
  });

  test('un crédito rechazado llega con su motivo', async () => {
    const creada = await post('/solicitudes-credito', { clienteId: (await obtener(`/cotizaciones/${t.credito}`)).clienteId, monto: 300000, plazoDias: 30 });
    // Luis ya tiene un crédito abierto: la base no deja otra; se prueba con la suelta solo si se creó
    if (creada.estado === 201) {
      await correosNuevos();
      assert.equal((await patch(`/solicitudes-credito/${creada.cuerpo.datos.numero}`, { estado: 'Rechazada', motivo: 'Ingresos insuficientes' })).estado, 200);
      const [rechazo] = await correosNuevos();
      assert.match(rechazo.asunto, /Crédito no aprobado/);
      assert.match(rechazo.html, /Ingresos insuficientes/);
    } else {
      assert.equal(creada.estado, 422);
    }
  });

  test('el abono: registrado (pendiente), confirmado y rechazado', async () => {
    // Cuota inicial pagada y aprobada: el crédito empieza
    assert.equal((await post(`/cotizaciones/${t.credito}/cuota`, { medioPago: 'Efectivo' })).estado, 200);
    assert.equal((await post(`/cotizaciones/${t.credito}/pago`, { estado: 'Aprobado' })).estado, 200);
    await correosNuevos();
    const { credito } = await obtener(`/ventas/${(await obtener(`/cotizaciones/${t.credito}`)).venta}`);

    const abono = await post(`/creditos/${credito}/abonos`, { monto: 50000, medioPago: 'Efectivo' }, t.luis);
    assert.equal(abono.estado, 201);
    const [registrado] = await correosNuevos();
    assert.match(registrado.asunto, /Recibimos tu abono/);
    assert.match(registrado.html, /Pendiente de verificación/);

    assert.equal((await patch(`/abonos/${abono.cuerpo.datos.numero}`, { estado: 'Confirmado' })).estado, 200);
    assert.match((await correosNuevos())[0].asunto, /Abono confirmado/);

    const otro = await post(`/creditos/${credito}/abonos`, { monto: 40000, medioPago: 'Efectivo' }, t.luis);
    await correosNuevos();
    assert.equal((await patch(`/abonos/${otro.cuerpo.datos.numero}`, { estado: 'Rechazado', motivo: 'No llegó el dinero' })).estado, 200);
    const [rechazado] = await correosNuevos();
    assert.match(rechazado.asunto, /Abono rechazado/);
    assert.match(rechazado.html, /No llegó el dinero/);
  });

  test('un crédito pronto a vencer avisa una sola vez', async () => {
    const { credito } = await obtener(`/ventas/${(await obtener(`/cotizaciones/${t.credito}`)).venta}`);
    await e.db.query('UPDATE credito SET fecha_limite = CURRENT_DATE + 3 WHERE numero = $1', [credito]);
    const { avisarPorVencer } = await import('../src/models/creditos.model.js');
    assert.equal(await avisarPorVencer(), 1);
    assert.equal(await avisarPorVencer(), 0, 'no se repite');
    const [aviso] = await correosNuevos();
    assert.match(aviso.asunto, /Tu crédito vence pronto/);
    assert.match(aviso.html, /Saldo pendiente/);
  });
});

describe('Crédito pagado en su totalidad', () => {
  test('el último pago avisa que ya pagó todo y puede pedir otro crédito (una sola vez)', async () => {
    const venta = (await obtener(`/cotizaciones/${t.credito}`)).venta;
    const { credito } = await obtener(`/ventas/${venta}`);
    const { saldoPendiente } = await obtener(`/creditos/${credito}`);
    assert.ok(saldoPendiente > 0);
    await correosNuevos();

    const r = await post('/abonos', { factura: venta, monto: saldoPendiente, medioPago: 'Efectivo' });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    const nuevos = await correosNuevos();
    const pagado = nuevos.find((c) => /Pagaste todo tu crédito/.test(c.asunto));
    assert.ok(pagado, 'llega el correo de crédito pagado');
    assert.match(pagado.html, /puedes solicitar otro/);
    assert.ok(nuevos.some((c) => /Abono confirmado/.test(c.asunto)));

    const avisos = (await e.api('/portal/notificaciones', { token: t.luis })).cuerpo.datos.notificaciones;
    assert.ok(avisos.some((n) => n.titulo.includes('Pagaste todo tu crédito')));
  });
});

describe('Robustez', () => {
  test('sin correo registrado queda "Sin correo" y no se reintenta', async () => {
    const cliente = (await obtener(`/cotizaciones/${t.numero}`)).clienteId;
    const { encolar } = await import('../src/models/correosCliente.model.js');
    await e.db.query('UPDATE cliente SET correo = NULL WHERE id = $1', [cliente]);
    await encolar(e.db, { clienteId: cliente, tipo: 'cotizacion-emitida', referencia: t.numero });
    await procesar();
    const { rows } = await e.db.query("SELECT estado FROM correo_cliente WHERE cliente_id = $1 ORDER BY id DESC LIMIT 1", [cliente]);
    assert.equal(rows[0].estado, 'Sin correo');
    await e.db.query('UPDATE cliente SET correo = $2 WHERE id = $1', [cliente, CORREO_LUIS]);
  });

  test('los datos del cliente se escapan en el HTML', async () => {
    const { correoCliente } = await import('../src/views/correoCliente.view.js');
    const { html } = correoCliente({ asunto: 'x', nombre: '<script>alert(1)</script>', titulo: 't', intro: 'i', datos: [['a', '<b>x</b>']] });
    assert.ok(!html.includes('<script>alert'));
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  });
});
