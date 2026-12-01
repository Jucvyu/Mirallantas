import { crearApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { limpiarImagenes } from './utils/limpiezaImagenes.js';
import { adjuntarTiempoReal, cerrarConexiones } from './utils/tiempoReal.js';
import { vencerNoPagadas } from './controllers/reencauches.controller.js';
import { procesarEnvios } from './utils/envioComprobantes.js';
import { procesarCorreosCliente } from './utils/envioCorreosCliente.js';
import { avisarPorVencer } from './models/creditos.model.js';

/** Cada cuánto se revisan las llantas reencauchadas que el cliente no pagó. */
const REVISAR_NO_PAGADAS_MS = 60 * 60 * 1000;
const revisarPorVencer = () =>
  avisarPorVencer()
    .then(() => procesarCorreosCliente())
    .catch((e) => console.error('No se pudieron revisar los créditos por vencer:', e.message));
const revisarNoPagadas = () =>
  vencerNoPagadas().catch((e) => console.error('No se pudieron revisar las llantas sin pago:', e.message));

const servidor = crearApp().listen(config.puerto, () => {
  console.log(`API de MiraLlantas escuchando en http://localhost:${config.puerto} (${config.entorno})`);
  // Lo que haya quedado pendiente de la última vez
  limpiarImagenes();
  revisarNoPagadas();
  procesarEnvios();
  procesarCorreosCliente();
  revisarPorVencer();
});
// Tiempo real (Socket.IO) en el mismo puerto, en /api/socket
adjuntarTiempoReal(servidor);
setInterval(revisarNoPagadas, REVISAR_NO_PAGADAS_MS).unref();
// Comprobantes de venta por enviar (y reintentos de los que fallaron)
setInterval(procesarEnvios, 30 * 1000).unref();
// Correos al cliente por enviar (y sus reintentos)
setInterval(procesarCorreosCliente, 30 * 1000).unref();
// Créditos que vencen en los próximos días: aviso y correo (una vez por crédito)
setInterval(revisarPorVencer, REVISAR_NO_PAGADAS_MS).unref();

// Cierre ordenado: termina las peticiones en curso y libera las conexiones
const cerrar = () => {
  // Las conexiones de tiempo real quedan abiertas: se cierran para no esperarlas
  cerrarConexiones();
  servidor.close(async () => {
    await pool.end();
    process.exit(0);
  });
};
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
