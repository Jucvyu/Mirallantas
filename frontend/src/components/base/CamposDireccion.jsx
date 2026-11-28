import { useId } from 'react';
import { CircleCheck, Info, Truck } from 'lucide-react';
import { BORDER_ERR, BORDER_OK, INPUT, LABEL } from './formStyles';
import { useConfiguracionPublica } from '../../hooks/useConfiguracionPublica';

/** Texto del aviso de cobertura (el que pidió la empresa). */
const AVISO_COBERTURA =
  'Entrega gratis a estos municipios. Si tu pedido es para un municipio fuera del Valle de Aburrá, el flete será por cuenta del cliente.';

/**
 * Los cuatro campos de una dirección: municipio, barrio, dirección y
 * descripción adicional. Cada uno se guarda aparte.
 *
 *   <CamposDireccion valor={{ municipio, barrio, direccion, detalle }}
 *     onChange={(cambios) => …} errores={{ municipio, direccion }} mostrarCobertura />
 *
 * El municipio se escribe o se elige de la lista de la empresa
 * (Configuración → Empresa). Con `mostrarCobertura`, junto al campo aparece
 * el aviso de entrega gratis y, al elegir el municipio, si esa entrega es
 * gratis o si el flete corre por cuenta del cliente. La decisión sale del
 * municipio, no del texto de la dirección (la API la vuelve a tomar).
 *
 * Los errores de los obligatorios se calculan con erroresDireccion()
 * (utils/direcciones.js).
 */
export default function CamposDireccion({
  valor,
  onChange,
  onBlur,
  errores = {},
  mostrarCobertura = false,
  obligatorio = true,
  deshabilitado = false,
  etiquetaDireccion = 'Dirección',
  // Rejilla de los campos (en columnas angostas conviene una sola columna)
  columnas = 'sm:grid-cols-2',
}) {
  const id = useId();
  const { municipios, cobertura, cargando } = useConfiguracionPublica();
  const conGratis = municipios.filter((m) => m.entregaGratis);
  const estado = mostrarCobertura ? cobertura(valor.municipio) : null;
  const err = (campo) => (errores[campo] ? <p className="mt-1 text-xs font-medium text-red-500">{errores[campo]}</p> : null);
  const caja = (campo) => `${INPUT} ${errores[campo] ? BORDER_ERR : BORDER_OK} ${deshabilitado ? 'cursor-not-allowed opacity-50' : ''}`;
  const asterisco = obligatorio && !deshabilitado ? <span className="text-red-500">*</span> : null;

  return (
    <div className={`grid grid-cols-1 gap-4 ${columnas}`}>
      <div>
        <label htmlFor={`${id}-municipio`} className={LABEL}>
          Municipio {asterisco}
        </label>
        <input
          id={`${id}-municipio`}
          list={`${id}-municipios`}
          value={valor.municipio ?? ''}
          disabled={deshabilitado}
          maxLength={60}
          autoComplete="address-level2"
          placeholder="Medellín"
          onChange={(e) => onChange({ municipio: e.target.value })}
          onBlur={() => onBlur?.('municipio')}
          aria-invalid={Boolean(errores.municipio)}
          className={caja('municipio')}
        />
        <datalist id={`${id}-municipios`}>
          {municipios.map((m) => (
            <option key={`${m.nombre}-${m.departamento}`} value={m.nombre}>
              {m.entregaGratis ? 'Entrega gratis' : m.departamento}
            </option>
          ))}
        </datalist>
        {err('municipio')}
      </div>

      <div>
        <label htmlFor={`${id}-barrio`} className={LABEL}>
          Barrio
        </label>
        <input
          id={`${id}-barrio`}
          value={valor.barrio ?? ''}
          disabled={deshabilitado}
          maxLength={60}
          placeholder="Belén"
          onChange={(e) => onChange({ barrio: e.target.value })}
          className={caja('barrio')}
        />
        {err('barrio')}
      </div>

      {/* ---- Aviso de cobertura, junto al municipio ---- */}
      {mostrarCobertura && !deshabilitado && (
        <div className="col-span-full" aria-live="polite">
          {estado ? (
            estado.entregaGratis ? (
              <p className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <CircleCheck size={15} className="mt-px shrink-0" />
                Entrega gratis a {valor.municipio.trim()}.
              </p>
            ) : (
              <p className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                <Truck size={15} className="mt-px shrink-0" />
                {valor.municipio.trim()} está fuera de la cobertura de entrega gratis: el costo del flete será por cuenta
                del cliente.
              </p>
            )
          ) : (
            <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
              <Info size={15} className="mt-px shrink-0 text-amber-500" />
              <span>
                {AVISO_COBERTURA}
                {conGratis.length > 0 ? (
                  <span className="mt-1 block font-semibold text-slate-700 dark:text-slate-200">
                    {conGratis.map((m) => m.nombre).join(', ')}.
                  </span>
                ) : (
                  !cargando && (
                    <span className="mt-1 block text-slate-400">La empresa aún no ha definido los municipios con entrega gratis.</span>
                  )
                )}
              </span>
            </p>
          )}
        </div>
      )}

      <div>
        <label htmlFor={`${id}-direccion`} className={LABEL}>
          {etiquetaDireccion} {asterisco}
        </label>
        <input
          id={`${id}-direccion`}
          value={valor.direccion ?? ''}
          disabled={deshabilitado}
          maxLength={80}
          autoComplete="street-address"
          placeholder="Calle 30 # 76-25"
          onChange={(e) => onChange({ direccion: e.target.value })}
          onBlur={() => onBlur?.('direccion')}
          aria-invalid={Boolean(errores.direccion)}
          className={caja('direccion')}
        />
        {err('direccion')}
      </div>

      <div>
        <label htmlFor={`${id}-detalle`} className={LABEL}>
          Descripción adicional
        </label>
        <input
          id={`${id}-detalle`}
          value={valor.detalle ?? ''}
          disabled={deshabilitado}
          maxLength={120}
          placeholder="Local al lado de la estación de gasolina"
          onChange={(e) => onChange({ detalle: e.target.value })}
          className={caja('detalle')}
        />
        {err('detalle')}
      </div>
    </div>
  );
}
