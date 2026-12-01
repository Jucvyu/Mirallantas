import { useState } from 'react';
import { Check, Ruler, ShoppingCart } from 'lucide-react';
import { Link } from 'react-router-dom';
import Modal from '../../components/base/Modal';

/**
 * Elegir la medida de una llanta para agregarla al carro de cotización
 * (desde el botón "Agregar" del catálogo, cuando el producto tiene varias
 * medidas). Muestra cada medida con su posición e índice de carga; al
 * elegir una se agrega una unidad (la cantidad se ajusta en el carro).
 *
 *   grupo      { base, referencias } — el producto y sus medidas a la venta
 *   enCarro    (referencia) => boolean
 *   onElegir   (referencia) => void
 */
export default function ElegirMedidaModal({ grupo, enCarro, onElegir, onClose }) {
  const [elegida, setElegida] = useState(null);
  const p = grupo.base;
  // Ordenadas por medida y posición, para encontrarlas rápido
  const medidas = [...grupo.referencias].sort(
    (a, b) => String(a.medidas).localeCompare(String(b.medidas)) || String(a.posicion ?? '').localeCompare(String(b.posicion ?? '')),
  );

  return (
    <Modal
      title="Elige la medida"
      subtitle={`${String(p.nombre).toLowerCase().startsWith(String(p.marca).toLowerCase()) ? p.nombre : `${p.marca} ${p.nombre}`} · ${medidas.length} medidas`}
      icon={<Ruler size={17} />}
      size="md"
      onClose={onClose}
      footer={(cerrar) => (
        <>
          <Link to="/portal/carro" className="mr-auto text-sm font-semibold text-amber-700 hover:underline dark:text-amber-400">
            Ver mi carro
          </Link>
          <button
            type="button"
            onClick={cerrar}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-brand-navy-800 dark:text-slate-200 dark:hover:bg-brand-navy-700"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={!elegida}
            onClick={() => {
              onElegir(elegida);
              cerrar();
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ShoppingCart size={15} /> Agregar al carro
          </button>
        </>
      )}
    >
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Selecciona la medida que necesitas para agregarla a tu carro de cotización.</p>
      <div role="radiogroup" aria-label="Medidas disponibles" className="grid gap-2 sm:grid-cols-2">
        {medidas.map((r) => {
          const activa = elegida?.id === r.id;
          const yaEsta = enCarro(r);
          return (
            <button
              key={r.id}
              type="button"
              role="radio"
              aria-checked={activa}
              onClick={() => setElegida(r)}
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                activa
                  ? 'border-amber-400 bg-amber-400/10 ring-2 ring-amber-400/40'
                  : 'border-slate-200 hover:border-amber-300 dark:border-white/10 dark:hover:border-amber-400/50'
              }`}
            >
              <span className="min-w-0">
                <span className="block text-sm font-bold tabular-nums text-slate-900 dark:text-white">{r.medidas}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  {[r.posicion, r.indiceCarga ? `Carga ${r.indiceCarga}` : null].filter(Boolean).join(' · ') || 'Uso general'}
                </span>
                {yaEsta && <span className="mt-1 block text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">Ya está en tu carro</span>}
              </span>
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                  activa ? 'border-amber-400 bg-amber-400 text-slate-900' : 'border-slate-300 dark:border-white/20'
                }`}
              >
                {activa && <Check size={12} />}
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
