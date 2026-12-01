import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { maximoDe, useCart } from '../../context/CartContext';
import { useRecurso } from '../../hooks/useRecurso';
import { productosService } from '../../services';
import CatalogoListado from '../shared/CatalogoListado';
import ElegirMedidaModal from './ElegirMedidaModal';

/**
 * Catálogo de llantas del portal. Sin precios ni stock: cada tarjeta abre
 * el detalle del producto, donde el cliente elige posición, medida y
 * cantidad. También tiene un botón "Agregar" para llevarla al carro sin
 * abrirla:
 *   · con una sola medida, se agrega de una vez;
 *   · con varias, se abre un modal para elegir la medida.
 * El carro tiene su propia página (/portal/carro). La llanta reencauchada,
 * unidad única con precio fijo, se agrega una sola vez. El precio se
 * confirma después en la cotización formal.
 */
export default function CatalogoPage() {
  // A un cliente la API solo le envía los productos activos; si mira el
  // personal, se filtran aquí.
  const productos = useRecurso(productosService);
  const catalogo = useMemo(() => productos.filas.filter((p) => p.disponible ?? p.activo), [productos.filas]);
  const cart = useCart();
  const [eligiendo, setEligiendo] = useState(null);
  // Aviso breve de lo que se acaba de agregar
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    if (!aviso) return undefined;
    const t = setTimeout(() => setAviso(null), 3500);
    return () => clearTimeout(t);
  }, [aviso]);

  const enCarro = (r) => cart.productos.some((x) => x.id === r.id);
  // El nombre del producto a veces ya trae la marca: no se repite
  const nombreDe = (r) => (String(r.nombre).toLowerCase().startsWith(String(r.marca).toLowerCase()) ? r.nombre : `${r.marca} ${r.nombre}`);

  /** Agrega una unidad de la medida (la reencauchada, solo si no está ya). */
  const agregarMedida = (r) => {
    const yaEsta = cart.productos.find((x) => x.id === r.id);
    if (yaEsta && yaEsta.cantidad >= maximoDe(r)) {
      setAviso({ texto: `${nombreDe(r)} ${r.medidas} ya está en tu carro.`, clave: Date.now() });
      return false;
    }
    cart.addProducto(r, 1);
    setAviso({ texto: `Agregaste ${nombreDe(r)} ${r.medidas} a tu carro.`, clave: Date.now() });
    return true;
  };

  /** Botón "Agregar" de la tarjeta: una medida → directo; varias → elegir. */
  const agregar = (grupo) => {
    if (grupo.referencias.length === 1) return agregarMedida(grupo.referencias[0]);
    setEligiendo(grupo);
    return false;
  };

  return (
    <div>
      <h1 className="mb-4 text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">Catálogo de Llantas</h1>
      <CatalogoListado
        productos={catalogo}
        cargando={productos.cargando}
        error={productos.error}
        base="/portal/catalogo"
        columnas="sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        onAgregar={agregar}
      />

      {eligiendo && (
        <ElegirMedidaModal grupo={eligiendo} enCarro={enCarro} onElegir={agregarMedida} onClose={() => setEligiendo(null)} />
      )}

      {aviso && (
        <div
          key={aviso.clave}
          role="status"
          className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-brand-navy-900 px-4 py-3 text-sm text-white shadow-xl ring-1 ring-white/10 dark:bg-slate-100 dark:text-slate-900"
        >
          <CheckCircle2 size={17} className="shrink-0 text-emerald-400 dark:text-emerald-600" />
          <span>{aviso.texto}</span>
          <Link to="/portal/carro" className="whitespace-nowrap font-bold text-amber-400 hover:underline dark:text-amber-700">
            Ver mi carro
          </Link>
        </div>
      )}
    </div>
  );
}
