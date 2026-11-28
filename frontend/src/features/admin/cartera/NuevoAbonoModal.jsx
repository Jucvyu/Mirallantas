import { useEffect, useMemo, useRef, useState } from 'react';
import SearchSelect from '../../../components/base/SearchSelect';
import SelectCampo from '../../../components/base/SelectCampo';
import { useRecurso } from '../../../hooks/useRecurso';
import { abonosService, clientesSeleccionablesService, nuevaClaveIdempotencia } from '../../../services';
import { opcionesClientes } from '../../../utils/opciones';
import ResumenCliente from '../../../components/base/ResumenCliente';
import { leerImagen, TIPOS_IMAGEN } from '../../../utils/imagenes';
import { Check, ChevronDown, ImagePlus, Wallet, X } from 'lucide-react';
import AvisoError from '../../../components/base/AvisoError';
import Modal from '../../../components/base/Modal';
import {
  BORDER_ERR as BORDE_ERR,
  BORDER_OK as BORDE_OK,
  INPUT as CAMPO,
  LABEL,
  SECTION,
  formatoMiles,
} from '../../../components/base/formStyles';
import { ABONO_MINIMO, mediosPago } from '../../../constantes';
import { useValidacion } from '../../../hooks/useValidacion';
import { useEnvio } from '../../../hooks/useEnvio';
import { formatCOP, parseCOP } from '../../../utils/formato';
import Skeleton from '../../../components/base/Skeleton';

/**
 * "Nuevo abono" del administrador: un pago sobre una FACTURA.
 *
 * La factura es la venta a crédito (VEN-…): su crédito guarda el saldo. Se
 * busca primero el cliente y luego su factura, entre las que de verdad
 * admiten pagos (no anuladas, con crédito activo y saldo). Si el modal se
 * abre desde un crédito (`creditoFijo`), la factura es la de ese crédito.
 *
 * Al guardar, la API registra el abono como confirmado y resta el saldo en
 * la misma operación (si algo falla, no queda ninguno de los dos). El monto
 * no puede superar el saldo.
 *
 * Si el cliente tiene una sola factura pendiente, se elige sola. El pago
 * puede ser mixto (efectivo + transferencia): las dos partes deben sumar el
 * total. El comprobante de la transferencia es opcional para el asesor.
 */

/** Opción del pago mixto en la lista de métodos (la API lo recibe como "Mixto"). */
const MIXTO = 'Efectivo + transferencia';
export default function NuevoAbonoModal({ creditoFijo = null, onSubmit, onClose }) {
  // Una clave por formulario abierto: si el envío se repite, no se duplica el abono
  const [claveIdempotencia] = useState(nuevaClaveIdempotencia);
  const clientes = useRecurso(clientesSeleccionablesService);
  const opcionesCliente = useMemo(() => opcionesClientes(clientes.filas), [clientes.filas]);
  const [clienteId, setClienteId] = useState(creditoFijo?.clienteId ?? '');
  const [facturas, setFacturas] = useState([]);
  const [cargandoFacturas, setCargandoFacturas] = useState(Boolean(creditoFijo?.clienteId));
  const [errorFacturas, setErrorFacturas] = useState('');
  const [facturaNumero, setFacturaNumero] = useState(creditoFijo?.venta || '');
  const [comprobante, setComprobante] = useState('');
  const archivo = useRef(null);
  const [monto, setMonto] = useState('');
  const [metodo, setMetodo] = useState('');
  // Pago mixto: cuánto fue en efectivo y cuánto por transferencia
  const [efectivo, setEfectivo] = useState('');
  const [transferencia, setTransferencia] = useState('');
  const [errorArchivo, setErrorArchivo] = useState('');
  // Se avisa cuando el monto se recortó solo por superar el saldo
  const [recortado, setRecortado] = useState(false);
  const { enviando, errorEnvio, enviar } = useEnvio();

  // Facturas del cliente elegido (se vuelven a pedir si cambia el cliente)
  useEffect(() => {
    if (!clienteId) return undefined;
    let vigente = true;
    abonosService
      .facturas(clienteId)
      .then((filas) => {
        if (!vigente) return;
        setFacturas(filas);
        // Una sola factura pendiente: se elige sola
        if (filas.length === 1 && !creditoFijo) setFacturaNumero(filas[0].numero);
      })
      .catch((e) => vigente && setErrorFacturas(e.message))
      .finally(() => vigente && setCargandoFacturas(false));
    return () => {
      vigente = false;
    };
  }, [clienteId, creditoFijo]);

  const factura = facturas.find((f) => f.numero === facturaNumero) ?? null;
  const opcionesFactura = useMemo(
    () =>
      facturas.map((f) => ({
        valor: f.numero,
        etiqueta: `${f.numero} · ${f.cliente}`,
        detalle: `Saldo ${formatCOP(f.saldoPendiente)} · ${f.fecha} · Crédito ${f.credito}`,
      })),
    [facturas],
  );

  const valor = parseCOP(monto);
  const saldoActual = factura ? factura.saldoPendiente : 0;
  const saldoNuevo = Math.max(0, saldoActual - valor);

  // Cuando queda menos del abono mínimo, el último pago tiene que ser por el
  // saldo completo: el monto se fija y no se puede cambiar.
  const pagoTotalObligatorio = Boolean(factura) && saldoActual > 0 && saldoActual < ABONO_MINIMO;
  useEffect(() => {
    if (pagoTotalObligatorio) setMonto(formatoMiles(String(saldoActual)));
  }, [pagoTotalObligatorio, saldoActual]);

  const esMixto = metodo === MIXTO;
  const valorEfectivo = parseCOP(efectivo);
  const valorTransferencia = parseCOP(transferencia);
  // El pantallazo solo tiene sentido si hubo transferencia (sola o en el
  // mixto). Es opcional: el asesor ya vio el pago.
  const conTransferencia = metodo === 'Transferencia' || (esMixto && valorTransferencia > 0);

  const cargarComprobante = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    leerImagen(file)
      .then((dataUrl) => {
        setComprobante(dataUrl);
        setErrorArchivo('');
        tocar('comprobante');
      })
      .catch((error) => {
        setErrorArchivo(error.message);
        tocar('comprobante');
      });
  };

  /**
   * Nadie puede abonar más de lo que debe: si el asesor escribe un valor
   * mayor al saldo del crédito, el campo se ajusta solo al saldo total.
   */
  const escribirMonto = (texto) => {
    // Último pago obligatorio: el monto queda fijo en el saldo
    if (pagoTotalObligatorio) return;
    const limpio = formatoMiles(texto);
    if (factura && parseCOP(limpio) > saldoActual) {
      setMonto(formatoMiles(String(saldoActual)));
      setRecortado(true);
    } else {
      setMonto(limpio);
      setRecortado(false);
    }
    tocar('monto');
  };

  // Reglas del formulario: se revisan en vivo mientras el usuario escribe
  const { errores, tocar, validar } = useValidacion(() => {
    const next = {};
    if (!clienteId) next.cliente = 'Busca y selecciona el cliente';
    if (!factura) next.factura = 'Selecciona la factura que se está pagando';
    if (!valor) next.monto = 'Indica el monto pagado';
    if (!metodo) next.metodo = 'Selecciona el método de pago';
    if (esMixto) {
      if (!valorEfectivo) next.efectivo = 'Indica cuánto se pagó en efectivo';
      if (!valorTransferencia) next.transferencia = 'Indica cuánto se pagó por transferencia';
      if (valorEfectivo && valorTransferencia && valorEfectivo + valorTransferencia !== valor) {
        next.transferencia = `El efectivo y la transferencia suman ${formatCOP(valorEfectivo + valorTransferencia)}: deben sumar el total del abono (${formatCOP(valor)}).`;
      }
    }
    if (errorArchivo) next.comprobante = errorArchivo;
    return next;
  });

  /** Una parte del pago mixto: si el total ya está escrito, la otra se completa sola. */
  const escribirParte = (parte, texto) => {
    const limpio = formatoMiles(texto);
    const otra = Math.max(0, valor - parseCOP(limpio));
    if (parte === 'efectivo') {
      setEfectivo(limpio);
      if (valor && parseCOP(limpio) <= valor) setTransferencia(otra ? formatoMiles(String(otra)) : '');
    } else {
      setTransferencia(limpio);
      if (valor && parseCOP(limpio) <= valor) setEfectivo(otra ? formatoMiles(String(otra)) : '');
    }
    tocar('efectivo');
    tocar('transferencia');
  };

  const guardar = (close) => {
    if (!validar()) return;

    // POST /api/abonos con la factura; la fecha la pone el servidor
    const datos = {
      factura: factura.numero,
      monto: valor,
      medioPago: esMixto ? 'Mixto' : metodo,
      ...(esMixto ? { montoEfectivo: valorEfectivo, montoTransferencia: valorTransferencia } : {}),
      comprobante: conTransferencia ? comprobante || null : null,
      claveIdempotencia,
    };
    enviar(() => onSubmit(datos), close);
  };

  return (
    <Modal
      title="Nuevo abono"
      subtitle="Registra un pago sobre una factura (venta a crédito) con saldo."
      icon={<Wallet size={17} />}
      size="xl"
      onClose={onClose}
      footer={(close) => (
        <>
          <button
            type="button"
            onClick={close}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-brand-navy-800 dark:text-slate-200 dark:hover:bg-brand-navy-700"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={enviando || !factura}
            onClick={() => guardar(close)}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-900 shadow-sm shadow-amber-400/30 hover:bg-amber-300 disabled:cursor-wait disabled:opacity-60"
          >
            <Check size={16} /> {enviando ? 'Guardando…' : 'Guardar abono'}
          </button>
        </>
      )}
    >
      <div className="space-y-6">
        <AvisoError mensaje={errorEnvio} />

        {/* ---- Factura que se paga ---- */}
        <section>
          <div className="mb-3 flex items-center gap-3">
            <span className={SECTION}>Factura</span>
            <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
          </div>

          {creditoFijo && !creditoFijo.venta ? (
            // Un crédito aprobado tiene factura cuando su pedido se completa
            <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-xs font-medium text-amber-700 dark:text-amber-300">
              Este crédito todavía no tiene factura: la venta se genera cuando su cotización se completa. Hasta
              entonces, el cliente puede subir sus abonos desde el portal.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ab-cliente" className={LABEL}>
                  Cliente <span className="text-red-500">*</span>
                </label>
                {creditoFijo ? (
                  <div className={`${CAMPO} ${BORDE_OK}`}>{creditoFijo.cliente}</div>
                ) : (
                  <SearchSelect
                    id="ab-cliente"
                    value={clienteId}
                    options={opcionesCliente}
                    onChange={(id) => {
                      // Otra persona: la factura elegida ya no aplica
                      setClienteId(id);
                      setFacturaNumero('');
                      setFacturas([]);
                      setErrorFacturas('');
                      setCargandoFacturas(true);
                      tocar('cliente');
                    }}
                    placeholder="Buscar cliente…"
                    placeholderBusqueda="Nombre o número de documento"
                    error={Boolean(errores.cliente)}
                  />
                )}
                {!creditoFijo && <ResumenCliente cliente={clientes.filas.find((c) => c.id === clienteId)} />}
                {errores.cliente && <p className="mt-1 text-xs font-medium text-red-500">{errores.cliente}</p>}
              </div>

              <div>
                <label htmlFor="ab-factura" className={LABEL}>
                  Factura <span className="text-red-500">*</span>
                </label>
                {cargandoFacturas ? (
                  <Skeleton className="h-10 w-full rounded-lg" />
                ) : creditoFijo ? (
                  <div className={`${CAMPO} ${BORDE_OK}`}>{creditoFijo.venta}</div>
                ) : (
                  <SearchSelect
                    id="ab-factura"
                    value={facturaNumero}
                    options={opcionesFactura}
                    onChange={(numero) => {
                      setFacturaNumero(numero);
                      const elegida = facturas.find((f) => f.numero === numero);
                      // El monto escrito antes puede no caber en el saldo de esta factura
                      if (elegida && parseCOP(monto) > elegida.saldoPendiente) {
                        setMonto(formatoMiles(String(elegida.saldoPendiente)));
                        setRecortado(true);
                      }
                      tocar('factura');
                    }}
                    placeholder={clienteId ? 'Buscar factura…' : 'Primero elige el cliente'}
                    placeholderBusqueda="Número de la venta (VEN-…)"
                    error={Boolean(errores.factura)}
                  />
                )}
                {errorFacturas ? (
                  <p className="mt-1 text-xs font-medium text-red-500">{errorFacturas}</p>
                ) : errores.factura ? (
                  <p className="mt-1 text-xs font-medium text-red-500">{errores.factura}</p>
                ) : (
                  clienteId &&
                  !cargandoFacturas &&
                  facturas.length === 0 && (
                    <p className="mt-1 text-xs text-slate-400">Este cliente no tiene facturas con saldo pendiente.</p>
                  )
                )}
              </div>
            </div>
          )}
        </section>

        {/* ---- Pago ---- */}
        <section>
          <div className="mb-3 flex items-center gap-3">
            <span className={SECTION}>Pago</span>
            <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ab-monto" className={LABEL}>
                Monto pagado (COP) <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                  $
                </span>
                <input
                  id="ab-monto"
                  inputMode="numeric"
                  value={monto}
                  onChange={(e) => escribirMonto(e.target.value)}
                  readOnly={pagoTotalObligatorio}
                  placeholder="2.000.000"
                  className={`${CAMPO} ${errores.monto ? BORDE_ERR : BORDE_OK} pl-8 ${pagoTotalObligatorio ? 'cursor-not-allowed opacity-70' : ''}`}
                />
              </div>
              {errores.monto ? (
                <p className="mt-1 text-xs font-medium text-red-500">{errores.monto}</p>
              ) : pagoTotalObligatorio ? (
                <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                  El saldo es menor a {formatCOP(ABONO_MINIMO)}: este último abono debe pagar el total pendiente.
                </p>
              ) : (
                recortado && (
                  <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                    El abono no puede superar el saldo: se ajustó al total pendiente.
                  </p>
                )
              )}
            </div>

            <div>
              <label htmlFor="ab-metodo" className={LABEL}>
                Método de pago <span className="text-red-500">*</span>
              </label>
              <SelectCampo
                id="ab-metodo"
                value={metodo}
                options={[...mediosPago, MIXTO]}
                error={Boolean(errores.metodo)}
                onChange={(m) => {
                  setMetodo(m);
                  // Al pasar a mixto con el total escrito, todo arranca en efectivo
                  if (m === MIXTO && valor && !efectivo && !transferencia) setEfectivo(formatoMiles(String(valor)));
                  tocar('metodo');
                }}
              />
              {errores.metodo && <p className="mt-1 text-xs font-medium text-red-500">{errores.metodo}</p>}
            </div>
          </div>

          {/* ---- Pago mixto: cuánto por cada medio ---- */}
          {esMixto && (
            <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 p-4 dark:border-white/10 sm:grid-cols-2">
              {[
                { clave: 'efectivo', etiqueta: 'Valor en efectivo (COP)', valorCampo: efectivo },
                { clave: 'transferencia', etiqueta: 'Valor por transferencia (COP)', valorCampo: transferencia },
              ].map((p) => (
                <div key={p.clave}>
                  <label htmlFor={`ab-${p.clave}`} className={LABEL}>
                    {p.etiqueta} <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-slate-400">$</span>
                    <input
                      id={`ab-${p.clave}`}
                      inputMode="numeric"
                      value={p.valorCampo}
                      onChange={(e) => escribirParte(p.clave, e.target.value)}
                      placeholder="0"
                      className={`${CAMPO} ${errores[p.clave] ? BORDE_ERR : BORDE_OK} pl-8`}
                    />
                  </div>
                  {errores[p.clave] && <p className="mt-1 text-xs font-medium text-red-500">{errores[p.clave]}</p>}
                </div>
              ))}
              <p className="text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">
                Suma: <strong className="tabular-nums">{formatCOP(valorEfectivo + valorTransferencia)}</strong> de{' '}
                <strong className="tabular-nums">{formatCOP(valor)}</strong>
              </p>
            </div>
          )}

          {/* ---- Comprobante de la transferencia (opcional) ---- */}
          {conTransferencia && (
            <div className="mt-4">
              <span className={LABEL}>
                Comprobante de la transferencia <span className="font-normal text-slate-400">(opcional)</span>
              </span>
              {comprobante ? (
                <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
                  <img src={comprobante} alt="Comprobante" className="h-40 w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setComprobante('')}
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-black/60 text-white hover:bg-black/80"
                    aria-label="Quitar el comprobante"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => archivo.current?.click()}
                  className={`flex h-32 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-slate-400 hover:border-amber-400 hover:text-amber-500 ${
                    errores.comprobante ? 'border-red-400' : 'border-slate-200 dark:border-white/10'
                  }`}
                >
                  <ImagePlus size={24} strokeWidth={1.5} />
                  <span className="text-xs font-medium">Sube el pantallazo de la consignación</span>
                </button>
              )}
              <input ref={archivo} type="file" accept={TIPOS_IMAGEN} className="hidden" onChange={cargarComprobante} />
              {errores.comprobante ? (
                <p className="mt-1 text-xs font-medium text-red-500">{errores.comprobante}</p>
              ) : (
                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  Queda guardado con el abono y se puede consultar después.
                </p>
              )}
            </div>
          )}

          {/* El saldo no se captura: se muestra ya calculado */}
          {factura && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  Saldo actual
                </p>
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{formatCOP(saldoActual)}</p>
              </div>
              <ChevronDown size={16} className="-rotate-90 text-slate-300 dark:text-slate-600" />
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  Saldo tras el abono
                </p>
                <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {formatCOP(saldoNuevo)}
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
