import { CURRENT_RESTAURANT, MenuMode } from '../types';

/**
 * Alcance del menú que están viendo las pantallas de Productos, Añadir y Estructura del menú.
 *  - "chain": se edita el menú CENTRAL del restaurante (filas con restaurant_id nulo y chain_id).
 *  - "local": se trabaja dentro de un local. Si el restaurante usa menú propio por local, las filas son del local;
 *    si usa menú compartido, las filas son las del restaurante y el local solo ajusta precio, disponibilidad y stock.
 */
export interface MenuScope {
  kind: 'chain' | 'local';
  chainId: string | null;
  restaurantId: string | null;
  mode: MenuMode;
  /** El contenido del menú (platos, categorías, encabezados) vive en el restaurante y no en el local */
  centralMenu: boolean;
  /** Se pueden crear/editar/borrar platos y categorías en esta pantalla */
  canEditContent: boolean;
  /** El local puede fijar su propio precio sobre el menú central */
  localPrices: boolean;
}

let chainScope: { chainId: string; mode: MenuMode } | null = null;

/** Lo llama el Layout según la ruta: dentro de /super-admin/chain/:id/... el alcance es el menú central */
export const setChainScope = (s: { chainId: string; mode: MenuMode } | null) => { chainScope = s; };

export const getMenuScope = (): MenuScope | null => {
  if (chainScope) {
    return { kind: 'chain', chainId: chainScope.chainId, restaurantId: null, mode: chainScope.mode, centralMenu: true, canEditContent: true, localPrices: false };
  }
  const r = CURRENT_RESTAURANT;
  if (!r?.id) return null;
  const mode: MenuMode = (r.chains?.menu_mode as MenuMode) || 'per_local';
  const central = mode !== 'per_local';
  return {
    kind: 'local',
    chainId: r.chain_id ?? null,
    restaurantId: r.id,
    mode,
    centralMenu: central,
    canEditContent: !central,
    localPrices: mode === 'shared_local_prices',
  };
};

/** Filtro PostgREST (para .or) que selecciona las filas del menú del alcance actual */
export const menuOwnerOr = (s: MenuScope | null = getMenuScope()): string => {
  if (!s) return 'id.is.null';
  if (s.centralMenu && s.chainId) return `and(chain_id.eq.${s.chainId},restaurant_id.is.null)`;
  return `restaurant_id.eq.${s.restaurantId}`;
};

/** Campos de propietario para insertar una fila de menú en el alcance actual */
export const menuOwnerFields = (s: MenuScope | null = getMenuScope()): { restaurant_id: string | null; chain_id?: string | null } => {
  if (!s) return { restaurant_id: null };
  if (s.centralMenu) return { restaurant_id: null, chain_id: s.chainId };
  return { restaurant_id: s.restaurantId };
};

/** Identificador para claves locales (etiquetas guardadas, carpeta de imágenes) */
export const menuScopeKey = (s: MenuScope | null = getMenuScope()): string =>
  s ? (s.centralMenu ? `chain_${s.chainId}` : String(s.restaurantId)) : '';

/** Prefijo de rutas: el menú central vive bajo /super-admin/chain/:id */
export const menuPath = (path: string, s: MenuScope | null = getMenuScope()): string =>
  s?.kind === 'chain' ? `/super-admin/chain/${s.chainId}${path}` : path;

/**
 * Banners y promociones: sus filas propias son del restaurante (cadena) en la ruta del restaurante y del local en la
 * ruta del local, sin importar el modo de menú (a diferencia de platos y categorías).
 */
export const contentOwnerOr = (s: MenuScope | null = getMenuScope()): string => {
  if (!s) return 'id.is.null';
  if (s.kind === 'chain' && s.chainId) return `and(chain_id.eq.${s.chainId},restaurant_id.is.null)`;
  return `restaurant_id.eq.${s.restaurantId}`;
};

export const contentOwnerFields = (s: MenuScope | null = getMenuScope()): { restaurant_id: string | null; chain_id?: string | null } => {
  if (!s) return { restaurant_id: null };
  if (s.kind === 'chain') return { restaurant_id: null, chain_id: s.chainId };
  return { restaurant_id: s.restaurantId };
};

/** ¿Una fila del restaurante (con sus locales elegidos) aplica a este local? Sin locales elegidos = todos. */
export const appliesToLocal = (localeIds: string[] | undefined, restaurantId: string | null): boolean =>
  !localeIds || localeIds.length === 0 || (!!restaurantId && localeIds.includes(restaurantId));
