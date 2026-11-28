import { FaWhatsapp } from 'react-icons/fa';
import { useLocation } from 'react-router-dom';
import { useConfiguracionPublica } from '../../hooks/useConfiguracionPublica';
import { enlaceWhatsApp } from '../../utils/whatsapp';

/** Pantallas donde el botón estorbaría (el panel del personal y el acceso). */
const SIN_BOTON = [/^\/admin/, /^\/login/];

/**
 * Botón flotante de WhatsApp, abajo a la derecha, visible mientras se navega
 * el sitio y el portal. Abre el chat de la empresa en otra pestaña.
 *
 * El número sale de un solo lugar: Configuración → Empresa (campo WhatsApp)
 * y, si aún no se ha registrado, el de VITE_WHATSAPP_NUMERO (src/config.js).
 */
export default function BotonWhatsApp() {
  const { pathname } = useLocation();
  const { whatsapp, empresa } = useConfiguracionPublica();
  if (!whatsapp || SIN_BOTON.some((r) => r.test(pathname))) return null;

  const nombre = empresa?.nombre || 'MiraLlantas';
  return (
    <a
      href={enlaceWhatsApp(whatsapp, `Hola, ${nombre}. Quiero más información.`)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Escribir a ${nombre} por WhatsApp`}
      title="Escríbenos por WhatsApp"
      className="group fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg shadow-black/20 transition-transform duration-200 hover:scale-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#25D366]/40 active:scale-95 motion-reduce:transition-none sm:bottom-6 sm:right-6"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <FaWhatsapp size={30} aria-hidden="true" />
    </a>
  );
}
