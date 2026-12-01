import { useAuth } from '../context/AuthContext';
import { pantallaInicial } from '../permisos';

/**
 * A dónde lleva el botón "Acceder" de la página pública: sin sesión, al
 * login; con la sesión activa, directo a su pantalla de inicio (el personal
 * al dashboard o su primer módulo, el cliente a su portal), sin pedirle
 * otra vez sus datos.
 */
export function useRutaAcceder() {
  const { usuario } = useAuth();
  return usuario ? pantallaInicial(usuario) : '/login';
}
