import { useState } from 'react';
import { ChevronDown, History, ShieldCheck } from 'lucide-react';
import Badge from '../../components/base/Badge';
import { ESTADO_LLANTA_CLIENTE, fechaCorta, TONO_ORDEN } from './reencauche';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "9 dic 2026, 3:40 p. m." (sin hora si el cambio solo guardó el día). */
function fechaHora(valor) {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return String(valor ?? '');
  const dia = `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
  const conHora = d.getHours() || d.getMinutes();
  return conHora ? `${dia}, ${d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}` : dia;
}

/** Nombre de cada estado en el historial (el cliente ve sus propios textos). */
function nombreEstado(estado, paraCliente) {
  if (estado.startsWith('Revisada: ')) return estado === 'Revisada: Apta' ? 'Revisada: sirve para reencauche' : 'Revisada: no sirve para reencauche';
  if (estado === 'Por enviar') return paraCliente ? 'Cotización aceptada: esperando envío' : 'Aceptada: por enviar';
  return paraCliente ? (ESTADO_LLANTA_CLIENTE[estado] ?? estado) : estado;
}

/** Fechas en que cambió el estado de la llanta y, si tiene, hasta cuándo va su garantía. */
function HistorialLlanta({ llanta: l, paraCliente }) {
  const historial = l.historial ?? [];
  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
      {historial.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">Todavía no hay cambios de estado registrados.</p>
      ) : (
        <ol className="relative space-y-2 border-l border-slate-200 pl-4 dark:border-white/10">
          {historial.map((h, i) => (
            <li key={`${h.estado}-${i}`} className="relative">
              <span
                className={`absolute -left-[1.3rem] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-brand-navy-800 ${
                  i === historial.length - 1 ? 'bg-amber-400' : 'bg-slate-300 dark:bg-slate-500'
                }`}
              />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{nombreEstado(h.estado, paraCliente)}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{fechaHora(h.fecha)}</p>
            </li>
          ))}
        </ol>
      )}
      {/* Garantía: la fecha máxima que se fijó al emitir la cotización */}
      {l.garantiaHasta ? (
        <p className="mt-2.5 flex items-start gap-1.5 border-t border-slate-200 pt-2 text-xs dark:border-white/10">
          <ShieldCheck size={14} className="mt-px shrink-0 text-emerald-500" />
          <span className="text-slate-600 dark:text-slate-300">
            Garantía vigente hasta el <b className="font-semibold text-slate-800 dark:text-slate-100">{fechaCorta(l.garantiaHasta)}</b>
          </span>
        </p>
      ) : (
        l.resultado === 'Apta' && <p className="mt-2.5 border-t border-slate-200 pt-2 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">Sin garantía.</p>
      )}
    </div>
  );
}

const previosTexto = (n) => (n ? `${n} ${n === 1 ? 'reencauche previo' : 'reencauches previos'}` : 'Sin reencauches previos');

/**
 * Llantas revisadas de una solicitud, una por fila: qué se encontró, en qué
 * va y cuánto vale. Lo que no se cobra (no apta o rechazada en la planta) lo
 * dice en vez de mostrar un valor.
 *
 *   paraCliente  usa los textos que ve el cliente en el portal
 *   conHistorial cada llanta lleva "Ver historial" (fechas de cada estado y garantía)
 */
export default function LlantasLista({ llantas, paraCliente = false, conHistorial = false }) {
  // Llantas con el historial abierto (cada una se abre por separado)
  const [abiertas, setAbiertas] = useState({});
  return (
    <ul className="divide-y divide-slate-100 dark:divide-white/5">
      {llantas.map((l) => {
        const apta = l.resultado === 'Apta';
        const noSeCobra = !apta || l.estado === 'Rechazada en planta' || l.estado === 'No pagada';

        // Lo que se dice debajo de la llanta: la banda, o por qué no sirvió
        const detalle = !apta
          ? l.motivoNoApta
          : l.estado === 'Rechazada en planta'
            ? `${paraCliente ? 'La reencauchadora no pudo reencaucharla' : 'Rechazada en planta'}: ${l.motivoPlanta}`
            : l.estado === 'No pagada'
              ? paraCliente
                ? 'No se pagó a tiempo: ya no está apartada para ti'
                : `No pagada: pasó al catálogo${l.productoCodigo ? ` (${l.productoCodigo})` : ''}`
              : [l.banda, l.anchoMm && `${l.anchoMm} mm`, !paraCliente && l.tercero].filter(Boolean).join(' · ');

        const estado = !apta ? (
          <Badge tone="No apta">No apta</Badge>
        ) : l.estado ? (
          <Badge tone={TONO_ORDEN[l.estado]}>{paraCliente ? ESTADO_LLANTA_CLIENTE[l.estado] : l.estado}</Badge>
        ) : (
          <Badge tone="Apta">Apta</Badge>
        );

        return (
          <li key={l.id ?? l.posicion} className="py-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                Llanta {l.posicion} <span className="font-normal text-slate-400">· ID {l.identificador}</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {l.medida} · {previosTexto(l.reencauchesPrevios)}
              </p>
              {detalle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{detalle}</p>}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
              {estado}
              <div className="min-w-[7.5rem] text-right">
                {noSeCobra ? (
                  <span className="text-xs font-semibold text-slate-400">{l.estado === 'No pagada' ? 'No pagada' : 'No se cobra'}</span>
                ) : (
                  <>
                    <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-slate-100">{l.valorTexto}</p>
                    <p className="text-[11px] text-slate-400">
                      {l.estado === 'Entregada'
                        ? `Pagado · ${l.pagoMedio}`
                        : paraCliente
                          ? 'Pagas al recibirla'
                          : 'Se cobra al entregar'}
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>
          {conHistorial && (
            <>
              <button
                type="button"
                onClick={() => setAbiertas((a) => ({ ...a, [l.id ?? l.posicion]: !a[l.id ?? l.posicion] }))}
                aria-expanded={Boolean(abiertas[l.id ?? l.posicion])}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 hover:underline dark:text-amber-400"
              >
                <History size={13} /> {abiertas[l.id ?? l.posicion] ? 'Ocultar historial' : 'Ver historial'}
                <ChevronDown size={12} className={`transition-transform ${abiertas[l.id ?? l.posicion] ? 'rotate-180' : ''}`} />
              </button>
              {abiertas[l.id ?? l.posicion] && <HistorialLlanta llanta={l} paraCliente={paraCliente} />}
            </>
          )}
          </li>
        );
      })}
    </ul>
  );
}
