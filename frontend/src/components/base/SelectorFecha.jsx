import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { BORDER_ERR, BORDER_OK, INPUT } from './formStyles';
import { esDomingo } from '../../utils/formato';

/**
 * Selector de fecha (AAAA-MM-DD) con un calendario propio, para poder
 * deshabilitar días: el <input type="date"> del navegador no deja bloquear
 * los domingos.
 *
 *   <SelectorFecha id="f" value={fecha} onChange={setFecha} min="2026-11-29"
 *     max="2027-01-28" sinDomingos />
 *
 * Con `sinDomingos` los domingos se ven tachados y no se pueden elegir
 * (tampoco escribiéndolos: la API también lo rechaza). Se maneja con el
 * teclado: flechas para moverse, Enter para elegir y Escape para cerrar.
 */

const DIAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Fecha local → AAAA-MM-DD (sin pasar por UTC). */
const aISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** AAAA-MM-DD → fecha local a mediodía (así ningún cambio de hora la corre de día). */
const deISO = (s) => {
  const [a, m, d] = String(s).split('-').map(Number);
  return new Date(a, m - 1, d, 12);
};
const sumarDias = (iso, n) => {
  const d = deISO(iso);
  d.setDate(d.getDate() + n);
  return aISO(d);
};


export default function SelectorFecha({
  id,
  value,
  onChange,
  onBlur,
  min,
  max,
  sinDomingos = false,
  error = false,
  placeholder = 'Elige una fecha',
  disabled = false,
}) {
  const [abierto, setAbierto] = useState(false);
  const inicial = value || min || aISO(new Date());
  const [mes, setMes] = useState(() => inicial.slice(0, 7));
  const [enfocado, setEnfocado] = useState(inicial);
  const caja = useRef(null);
  const rejilla = useRef(null);
  const idCalendario = useId();

  const bloqueado = (iso) => (min && iso < min) || (max && iso > max) || (sinDomingos && esDomingo(iso));

  // Cierra al hacer clic fuera
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => {
      if (!caja.current?.contains(e.target)) {
        setAbierto(false);
        onBlur?.();
      }
    };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [abierto, onBlur]);

  // Al abrir, el foco va al día elegido (o al primero disponible)
  useEffect(() => {
    if (abierto) rejilla.current?.querySelector(`[data-dia="${enfocado}"]`)?.focus();
  }, [abierto, enfocado, mes]);

  const abrir = () => {
    if (disabled) return;
    const base = value || min || aISO(new Date());
    setMes(base.slice(0, 7));
    setEnfocado(base);
    setAbierto(true);
  };

  const elegir = (iso) => {
    if (bloqueado(iso)) return;
    onChange(iso);
    setAbierto(false);
    onBlur?.();
  };

  const mover = (n) => {
    const siguiente = sumarDias(enfocado, n);
    setEnfocado(siguiente);
    setMes(siguiente.slice(0, 7));
  };

  const teclas = (e) => {
    const accion = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (accion) {
      e.preventDefault();
      mover(accion);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      elegir(enfocado);
    } else if (e.key === 'Escape') {
      setAbierto(false);
    }
  };

  // Días del mes visible, empezando en lunes
  const [anio, numMes] = mes.split('-').map(Number);
  const primero = new Date(anio, numMes - 1, 1, 12);
  const desfase = (primero.getDay() + 6) % 7;
  const diasMes = new Date(anio, numMes, 0).getDate();
  const celdas = [
    ...Array.from({ length: desfase }, () => null),
    ...Array.from({ length: diasMes }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`),
  ];
  const cambiarMes = (n) => {
    const d = new Date(anio, numMes - 1 + n, 1, 12);
    setMes(aISO(d).slice(0, 7));
  };
  const hoy = aISO(new Date());
  const textoValor = value
    ? deISO(value).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  return (
    <div ref={caja} className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => (abierto ? setAbierto(false) : abrir())}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-controls={idCalendario}
        aria-invalid={error}
        className={`${INPUT} ${error ? BORDER_ERR : BORDER_OK} flex items-center gap-2 text-left ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
      >
        <CalendarDays size={16} className="shrink-0 text-slate-400" />
        <span className={`min-w-0 flex-1 truncate first-letter:uppercase ${value ? '' : 'font-normal text-slate-400'}`}>
          {textoValor || placeholder}
        </span>
        {value && !disabled && (
          <span
            role="button"
            tabIndex={0}
            aria-label="Quitar la fecha"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.stopPropagation();
                onChange('');
              }
            }}
            className="flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/10"
          >
            <X size={13} />
          </span>
        )}
      </button>

      {abierto && (
        <div
          id={idCalendario}
          role="dialog"
          aria-label="Calendario"
          className="absolute left-0 z-50 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl dark:border-white/10 dark:bg-brand-navy-800"
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => cambiarMes(-1)}
              aria-label="Mes anterior"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-bold capitalize text-slate-800 dark:text-slate-100">
              {MESES[numMes - 1]} {anio}
            </span>
            <button
              type="button"
              onClick={() => cambiarMes(1)}
              aria-label="Mes siguiente"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-400">
            {DIAS.map((d) => (
              <span key={d} className={d === 'D' && sinDomingos ? 'text-red-400' : ''}>
                {d}
              </span>
            ))}
          </div>
          <div ref={rejilla} role="grid" onKeyDown={teclas} className="mt-1 grid grid-cols-7 gap-1">
            {celdas.map((iso, i) =>
              iso ? (
                <button
                  key={iso}
                  type="button"
                  data-dia={iso}
                  tabIndex={iso === enfocado ? 0 : -1}
                  disabled={bloqueado(iso)}
                  aria-pressed={iso === value}
                  aria-label={`${deISO(iso).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' })}${
                    sinDomingos && esDomingo(iso) ? ' (domingo: no disponible)' : ''
                  }`}
                  title={sinDomingos && esDomingo(iso) ? 'Los domingos no recibimos solicitudes' : undefined}
                  onClick={() => elegir(iso)}
                  className={`flex h-9 items-center justify-center rounded-lg text-sm tabular-nums transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400 ${
                    iso === value
                      ? 'bg-amber-400 font-bold text-slate-900'
                      : bloqueado(iso)
                        ? `cursor-not-allowed text-slate-300 dark:text-slate-600 ${sinDomingos && esDomingo(iso) ? 'line-through' : ''}`
                        : 'text-slate-700 hover:bg-amber-400/15 dark:text-slate-200'
                  } ${iso === hoy && iso !== value ? 'ring-1 ring-amber-400/60' : ''}`}
                >
                  {Number(iso.slice(8))}
                </button>
              ) : (
                <span key={`vacio-${i}`} />
              ),
            )}
          </div>
          {sinDomingos && (
            <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-white/10 dark:text-slate-400">
              Los domingos no recibimos solicitudes.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
