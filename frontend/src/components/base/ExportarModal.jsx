import { useState } from 'react';
import { CalendarRange, Download, FileSpreadsheet, FileText, Sheet, TriangleAlert } from 'lucide-react';
import AvisoError from './AvisoError';
import Modal from './Modal';
import { exportar } from '../../utils/exportar';
import { useEmpresa } from '../../hooks/useEmpresa';

const OPCIONES = [
  { formato: 'pdf', titulo: 'PDF', detalle: 'Para imprimir o enviar', icono: FileText, color: 'text-red-500' },
  { formato: 'excel', titulo: 'Excel', detalle: 'Archivo .xlsx con formato', icono: FileSpreadsheet, color: 'text-emerald-600' },
  { formato: 'csv', titulo: 'CSV', detalle: 'Texto plano para otros programas', icono: Sheet, color: 'text-blue-500' },
];

const CAMPO_FECHA =
  'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30 dark:border-white/10 dark:bg-brand-navy-900 dark:text-slate-100';

/**
 * Modal de "Exportar": se elige el formato y se descarga el archivo.
 *
 *   <ExportarModal titulo="Clientes" resumen="24 registros" datos={() => ({ secciones })} onClose={…} />
 *
 * `datos` es una función: los datos se arman al elegir el formato (así
 * siempre salen los que se están viendo en ese momento).
 *
 * Opcionales:
 *   formatos  ['excel', 'csv'] — los formatos que se ofrecen (por defecto, los tres)
 *   rango     { minimo, maximo, contar(desde, hasta) } — pide un rango de
 *             fechas (AAAA-MM-DD) entre `minimo` y `maximo` antes de descargar;
 *             `datos(desde, hasta)` recibe el rango. Si el rango no tiene
 *             registros, se avisa y no se descarga un archivo vacío.
 */
export default function ExportarModal({ titulo, resumen, datos, onClose, formatos, rango }) {
  const [generando, setGenerando] = useState(null);
  const [error, setError] = useState('');
  const [desde, setDesde] = useState(rango?.minimo ?? '');
  const [hasta, setHasta] = useState(rango?.maximo ?? '');
  // El PDF lleva el encabezado con los datos de la empresa
  const { empresa } = useEmpresa();
  const opciones = formatos ? OPCIONES.filter((o) => formatos.includes(o.formato)) : OPCIONES;

  // ---- Rango de fechas: entre la primera fecha registrada y hoy ----
  let errorRango = '';
  if (rango) {
    if (!desde || !hasta) errorRango = 'Indica las dos fechas del rango.';
    else if (desde < rango.minimo) errorRango = `La fecha inicial no puede ser anterior al ${rango.minimo} (el primer registro).`;
    else if (hasta > rango.maximo) errorRango = `La fecha final no puede ser posterior a hoy (${rango.maximo}).`;
    else if (desde > hasta) errorRango = 'La fecha inicial no puede ser posterior a la final.';
  }
  const cantidad = rango && !errorRango ? rango.contar(desde, hasta) : null;
  const sinRegistros = cantidad === 0;
  const bloqueado = Boolean(generando) || Boolean(errorRango) || sinRegistros;

  const elegir = async (formato, cerrar) => {
    if (bloqueado) return;
    setGenerando(formato);
    setError('');
    try {
      await exportar(formato, { titulo, empresa, ...(rango ? datos(desde, hasta) : datos()) });
      cerrar();
    } catch (e) {
      setError(e.message || 'No se pudo generar el archivo.');
    } finally {
      setGenerando(null);
    }
  };

  return (
    <Modal title={`Exportar ${titulo.toLowerCase()}`} subtitle={resumen} icon={<Download size={17} />} size="sm" onClose={onClose}>
      {(cerrar) => (
        <div className="space-y-3">
          <AvisoError mensaje={error} />

          {rango && (
            <fieldset className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
              <legend className="flex items-center gap-1.5 px-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                <CalendarRange size={14} className="text-amber-500" /> Rango de fechas
              </legend>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Desde
                  <input
                    type="date"
                    value={desde}
                    min={rango.minimo}
                    max={hasta || rango.maximo}
                    onChange={(e) => setDesde(e.target.value)}
                    className={CAMPO_FECHA}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Hasta
                  <input
                    type="date"
                    value={hasta}
                    min={desde || rango.minimo}
                    max={rango.maximo}
                    onChange={(e) => setHasta(e.target.value)}
                    className={CAMPO_FECHA}
                  />
                </label>
              </div>
              {errorRango ? (
                <p className="mt-2 text-xs font-medium text-red-500">{errorRango}</p>
              ) : sinRegistros ? (
                <p role="alert" className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-400/10 px-2.5 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <TriangleAlert size={14} className="mt-px shrink-0" />
                  No hay registros entre el {desde} y el {hasta}: el archivo saldría vacío. Elige otro rango.
                </p>
              ) : (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Se exportarán <strong className="text-slate-700 dark:text-slate-200">{cantidad}</strong>{' '}
                  {cantidad === 1 ? 'registro' : 'registros'} de ese rango.
                </p>
              )}
            </fieldset>
          )}

          {opciones.map(({ formato, titulo: nombre, detalle, icono: Icono, color }) => (
            <button
              key={formato}
              type="button"
              disabled={bloqueado}
              onClick={() => elegir(formato, cerrar)}
              className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left transition-colors hover:border-amber-400 hover:bg-amber-400/5 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-white/5">
                <Icono size={20} className={color} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-slate-800 dark:text-slate-100">{nombre}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{detalle}</span>
              </span>
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                {generando === formato ? 'Generando…' : 'Descargar'}
              </span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
