import { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Check, ImagePlus, MapPin, Percent, Plus, Trash2, Truck, X } from 'lucide-react';
import AvisoError from '../../../components/base/AvisoError';
import PageHeader from '../../../components/base/PageHeader';
import Skeleton from '../../../components/base/Skeleton';
import { BORDER_ERR, BORDER_OK, INPUT, LABEL } from '../../../components/base/formStyles';
import { useAlCambiar } from '../../../hooks/useAlCambiar';
import { configuracionService } from '../../../services';
import { leerImagen, TIPOS_IMAGEN } from '../../../utils/imagenes';

/**
 * Configuración central (solo Administrador):
 *   · Empresa: los datos que encabezan todos los PDF (cotización,
 *     comprobante de venta y de abono) y el WhatsApp del botón flotante.
 *   · Interés de los créditos: se aplica a los créditos que se creen desde
 *     el cambio; los anteriores conservan el suyo.
 *   · Municipios: a cuáles se entrega gratis. El aviso del formulario de
 *     dirección decide con esta lista.
 */

const CAMPOS_EMPRESA = [
  { clave: 'nombre', etiqueta: 'Nombre comercial', obligatorio: true, placeholder: 'MiraLlantas' },
  { clave: 'razonSocial', etiqueta: 'Razón social', placeholder: 'Comercializadora Mirallantas S.A.S.' },
  { clave: 'nit', etiqueta: 'NIT', placeholder: '900123456-7' },
  { clave: 'direccion', etiqueta: 'Dirección', placeholder: 'Calle 34 #81-27' },
  { clave: 'municipio', etiqueta: 'Municipio', placeholder: 'Medellín' },
  { clave: 'departamento', etiqueta: 'Departamento', placeholder: 'Antioquia' },
  { clave: 'telefono', etiqueta: 'Teléfono', placeholder: '310 897 6943', inputMode: 'tel' },
  { clave: 'whatsapp', etiqueta: 'WhatsApp', placeholder: '310 897 6943', inputMode: 'tel', ayuda: 'Es el número del botón flotante del sitio.' },
  { clave: 'correo', etiqueta: 'Correo electrónico', placeholder: 'ventas@empresa.com', inputMode: 'email' },
  { clave: 'infoAdicional', etiqueta: 'Información adicional de contacto', placeholder: 'Horario: lunes a sábado de 7 a. m. a 5 p. m.', ancho: true },
];

const VACIA = Object.fromEntries(CAMPOS_EMPRESA.map((c) => [c.clave, '']));

/** Tarjeta de una sección de la página. */
function Seccion({ icono: Icono, titulo, descripcion, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-brand-navy-800 sm:p-6">
      <header className="mb-5 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-600 dark:text-amber-400">
          <Icono size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{titulo}</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{descripcion}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

function BotonGuardar({ guardando, onClick, children = 'Guardar' }) {
  return (
    <button
      type="button"
      disabled={guardando}
      onClick={onClick}
      className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-900 shadow-sm shadow-amber-400/30 hover:bg-amber-300 disabled:cursor-wait disabled:opacity-60"
    >
      <Check size={16} /> {guardando ? 'Guardando…' : children}
    </button>
  );
}

const Mensaje = ({ texto }) =>
  texto ? <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400" role="status">{texto}</p> : null;

// ---- Empresa -----------------------------------------------------------------

function FormEmpresa({ inicial, onGuardado }) {
  const [datos, setDatos] = useState({ ...VACIA, logoUrl: '', ...limpiar(inicial) });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [guardando, setGuardando] = useState(false);
  const archivo = useRef(null);

  const cambiar = (clave, valor) => {
    setDatos((d) => ({ ...d, [clave]: valor }));
    setErrores((e) => ({ ...e, [clave]: '' }));
    setOk('');
  };

  const validar = () => {
    const e = {};
    if (!datos.nombre.trim()) e.nombre = 'Escribe el nombre comercial.';
    if (datos.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.correo.trim())) e.correo = 'El correo no es válido.';
    for (const c of ['telefono', 'whatsapp']) {
      const n = datos[c].replace(/[\s-]/g, '');
      if (n && !/^(\+57)?(3\d{9}|60\d{8})$/.test(n)) e[c] = 'Celular (3xx xxx xxxx) o fijo (60x xxx xxxx).';
    }
    if (datos.nit && !/^[0-9][0-9.\-\s]*[0-9]$/.test(datos.nit.trim())) e.nit = 'Escribe el NIT con números.';
    setErrores(e);
    return Object.keys(e).length === 0;
  };

  const guardar = async () => {
    if (!validar()) return;
    setGuardando(true);
    setError('');
    try {
      const cuerpo = Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
      cuerpo.logoUrl = cuerpo.logoUrl || null;
      const guardada = await configuracionService.guardarEmpresa(cuerpo);
      setDatos({ ...VACIA, logoUrl: '', ...limpiar(guardada) });
      setOk('Datos de la empresa guardados. Ya salen en los PDF.');
      onGuardado?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  const subirLogo = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    leerImagen(file)
      .then((url) => cambiar('logoUrl', url))
      .catch((err) => setErrores((x) => ({ ...x, logoUrl: err.message })));
  };

  return (
    <div className="space-y-5">
      <AvisoError mensaje={error} />
      <div className="flex flex-col gap-5 lg:flex-row">
        {/* Logo */}
        <div className="shrink-0">
          <span className={LABEL}>Logo</span>
          {datos.logoUrl ? (
            <div className="relative h-32 w-32 overflow-hidden rounded-xl border border-slate-200 bg-white p-2 dark:border-white/10">
              <img src={datos.logoUrl} alt="Logo de la empresa" className="h-full w-full object-contain" />
              <button
                type="button"
                onClick={() => cambiar('logoUrl', '')}
                className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-black/60 text-white hover:bg-black/80"
                aria-label="Quitar el logo"
              >
                <X size={13} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => archivo.current?.click()}
              className="flex h-32 w-32 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-200 text-slate-400 hover:border-amber-400 hover:text-amber-500 dark:border-white/10"
            >
              <ImagePlus size={22} strokeWidth={1.5} />
              <span className="text-[11px] font-medium">Subir logo</span>
            </button>
          )}
          <input ref={archivo} type="file" accept={TIPOS_IMAGEN} className="hidden" onChange={subirLogo} />
          <p className={`mt-1 max-w-[8rem] text-[11px] ${errores.logoUrl ? 'font-medium text-red-500' : 'text-slate-400'}`}>
            {errores.logoUrl || 'PNG o JPG, se imprime en los PDF.'}
          </p>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
          {CAMPOS_EMPRESA.map((c) => (
            <div key={c.clave} className={c.ancho ? 'sm:col-span-2' : ''}>
              <label htmlFor={`emp-${c.clave}`} className={LABEL}>
                {c.etiqueta} {c.obligatorio && <span className="text-red-500">*</span>}
              </label>
              <input
                id={`emp-${c.clave}`}
                value={datos[c.clave]}
                inputMode={c.inputMode}
                placeholder={c.placeholder}
                maxLength={c.ancho ? 200 : 120}
                onChange={(e) => cambiar(c.clave, e.target.value)}
                aria-invalid={Boolean(errores[c.clave])}
                className={`${INPUT} ${errores[c.clave] ? BORDER_ERR : BORDER_OK}`}
              />
              {(errores[c.clave] || c.ayuda) && (
                <p className={`mt-1 text-xs ${errores[c.clave] ? 'font-medium text-red-500' : 'text-slate-400 dark:text-slate-500'}`}>
                  {errores[c.clave] || c.ayuda}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Mensaje texto={ok} />
        <BotonGuardar guardando={guardando} onClick={guardar}>
          Guardar datos de la empresa
        </BotonGuardar>
      </div>
    </div>
  );
}

/** null → '' para los inputs controlados. */
function limpiar(empresa) {
  if (!empresa) return {};
  return Object.fromEntries(
    [...CAMPOS_EMPRESA.map((c) => c.clave), 'logoUrl'].map((k) => [k, empresa[k] ?? '']),
  );
}

// ---- Interés ------------------------------------------------------------------

function FormInteres({ actual, actualizadoPor, actualizadoEn, onGuardado }) {
  const [valor, setValor] = useState(String(actual ?? '').replace('.', ','));
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [guardando, setGuardando] = useState(false);

  const numero = Number(valor.replace(',', '.'));
  const problema =
    valor.trim() === '' || !Number.isFinite(numero)
      ? 'Escribe el porcentaje como un número (por ejemplo 3,3).'
      : numero < 0
        ? 'El porcentaje no puede ser negativo.'
        : numero > 100
          ? 'El porcentaje no puede superar el 100 %.'
          : '';

  const guardar = async () => {
    if (problema) {
      setError(problema);
      return;
    }
    setGuardando(true);
    setError('');
    try {
      await configuracionService.guardarInteres(numero);
      setOk('Porcentaje guardado. Se usará en los créditos nuevos.');
      onGuardado?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="sm:w-56">
          <label htmlFor="cfg-interes" className={LABEL}>
            Interés de los créditos (%) <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <input
              id="cfg-interes"
              inputMode="decimal"
              value={valor}
              onChange={(e) => {
                setValor(e.target.value.replace(/[^\d,.]/g, ''));
                setOk('');
                setError('');
              }}
              aria-invalid={Boolean(error)}
              className={`${INPUT} ${error ? BORDER_ERR : BORDER_OK} pr-9`}
            />
            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-slate-400">%</span>
          </div>
        </div>
        <BotonGuardar guardando={guardando} onClick={guardar}>
          Guardar porcentaje
        </BotonGuardar>
      </div>
      {error ? (
        <p className="text-xs font-medium text-red-500">{error}</p>
      ) : (
        <Mensaje texto={ok} />
      )}
      <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
        Se suma al valor financiado de cada crédito nuevo (30, 60 o 90 días). Los créditos y cotizaciones que ya existen
        conservan el porcentaje con el que se pactaron.
        {actualizadoEn && (
          <span className="mt-1 block text-slate-400">
            Último cambio: {new Date(actualizadoEn).toLocaleString('es-CO')}
            {actualizadoPor ? ` · ${actualizadoPor}` : ''}
          </span>
        )}
      </p>
    </div>
  );
}

// ---- Municipios ----------------------------------------------------------------

function ListaMunicipios({ municipios, onCambio }) {
  const [nuevo, setNuevo] = useState('');
  const [gratis, setGratis] = useState(false);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(null);

  const ejecutar = async (clave, accion) => {
    setOcupado(clave);
    setError('');
    try {
      await accion();
      onCambio();
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(null);
    }
  };

  const agregar = () => {
    if (!nuevo.trim()) {
      setError('Escribe el nombre del municipio.');
      return;
    }
    ejecutar('nuevo', async () => {
      await configuracionService.crearMunicipio({ nombre: nuevo.trim(), entregaGratis: gratis });
      setNuevo('');
      setGratis(false);
    });
  };

  return (
    <div className="space-y-4">
      <AvisoError mensaje={error} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="cfg-municipio" className={LABEL}>
            Agregar municipio
          </label>
          <input
            id="cfg-municipio"
            value={nuevo}
            maxLength={60}
            placeholder="Rionegro"
            onChange={(e) => setNuevo(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && agregar()}
            className={`${INPUT} ${BORDER_OK}`}
          />
        </div>
        <label className="flex items-center gap-2 pb-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={gratis} onChange={(e) => setGratis(e.target.checked)} className="h-4 w-4 accent-amber-500" />
          Entrega gratis
        </label>
        <button
          type="button"
          onClick={agregar}
          disabled={ocupado === 'nuevo'}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:bg-brand-navy-900 dark:text-slate-200"
        >
          <Plus size={15} /> Agregar
        </button>
      </div>

      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
        {municipios.length === 0 && (
          <li className="px-4 py-6 text-center text-sm text-slate-400">
            Todavía no hay municipios. Agrega los que la empresa cubre con entrega gratis.
          </li>
        )}
        {municipios.map((m) => (
          <li key={m.id} className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${m.activo ? '' : 'opacity-60'}`}>
            <MapPin size={15} className="shrink-0 text-slate-400" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 dark:text-slate-100">
              {m.nombre} <span className="text-xs font-normal text-slate-400">· {m.departamento}</span>
            </span>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={m.entregaGratis}
                disabled={ocupado === m.id}
                onChange={(e) => ejecutar(m.id, () => configuracionService.actualizarMunicipio(m.id, { entregaGratis: e.target.checked }))}
                className="h-4 w-4 accent-amber-500"
              />
              Entrega gratis
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={m.activo}
                disabled={ocupado === m.id}
                onChange={(e) => ejecutar(m.id, () => configuracionService.actualizarMunicipio(m.id, { activo: e.target.checked }))}
                className="h-4 w-4 accent-amber-500"
              />
              Visible
            </label>
            <button
              type="button"
              disabled={ocupado === m.id}
              onClick={() => ejecutar(m.id, () => configuracionService.eliminarMunicipio(m.id))}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-500/10"
              aria-label={`Quitar ${m.nombre}`}
            >
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        El cliente elige el municipio al pedir. Si tiene entrega gratis se le avisa; si no está o no la tiene, se le
        informa que el flete corre por su cuenta.
      </p>
    </div>
  );
}

// ---- Página -----------------------------------------------------------------------

export default function EmpresaConfiguracionPage() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    configuracionService
      .obtener()
      .then((d) => {
        setDatos(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(cargar, [cargar]);
  useAlCambiar(cargar, ['configuracion']);

  return (
    <div>
      <PageHeader crumbs={['Inicio', 'Configuración', 'Empresa']} />
      <AvisoError mensaje={error} />
      {!datos ? (
        <div className="space-y-4">
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      ) : (
        <div className="space-y-5">
          {!datos.empresa && (
            <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm font-medium text-amber-700 dark:text-amber-300">
              La empresa todavía no tiene datos registrados: los PDF salen solo con el nombre. Complétalos aquí.
            </p>
          )}
          <Seccion icono={Building2} titulo="Datos de la empresa" descripcion="Encabezan todos los PDF: cotizaciones, comprobantes de venta y de abono.">
            {/* Se monta una vez: después de guardar, el formulario ya tiene lo guardado (y su aviso) */}
            <FormEmpresa inicial={datos.empresa} onGuardado={cargar} />
          </Seccion>
          <Seccion icono={Percent} titulo="Interés de los créditos" descripcion="Solo el Administrador lo cambia. No modifica créditos anteriores.">
            <FormInteres
              key={`i-${datos.interesCreditoPorcentaje}`}
              actual={datos.interesCreditoPorcentaje}
              actualizadoEn={datos.actualizadoEn}
              actualizadoPor={datos.actualizadoPor}
              onGuardado={cargar}
            />
          </Seccion>
          <Seccion icono={Truck} titulo="Cobertura de entrega gratis" descripcion="Municipios de destino de los pedidos y si la entrega es gratis.">
            <ListaMunicipios municipios={datos.municipios} onCambio={cargar} />
          </Seccion>
        </div>
      )}
    </div>
  );
}
