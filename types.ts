
export interface Restaurant {
  id: string;
  name: string;
  logo_url?: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  place_id?: string | null;
  access_code?: string;
  plan: 'Basic' | 'Premium' | 'Enterprise';
  chain_id?: string | null;
  chains?: { name: string; menu_mode?: MenuMode } | null;
}

// Restaurante (cadena): agrupa uno o más locales. Cada fila de "branches" en la base es un LOCAL.
export type MenuMode = 'shared' | 'shared_local_prices' | 'per_local';

export interface Chain {
  id: string;
  name: string;
  logo_url?: string | null;
  menu_mode: MenuMode;
}

export const MENU_MODES: { value: MenuMode; title: string; description: string }[] = [
  { value: 'shared', title: 'Un solo menú, mismos precios', description: 'Todos los locales usan el mismo menú y los mismos precios. Cada local puede apagar un plato y lleva su propio stock.' },
  { value: 'shared_local_prices', title: 'Mismo menú, precio propio por local', description: 'El menú se arma una sola vez, pero cada local puede cambiar el precio de un plato. Cada local lleva su propio stock.' },
  { value: 'per_local', title: 'Menú propio en cada local', description: 'Cada local arma su propio menú, con sus propios platos y precios.' },
];

export type UserRole = 'super_admin' | 'chain_admin' | 'branch_admin' | 'viewer';

export interface Profile {
  id: string;
  role: UserRole;
  branch_id: string | null;
  chain_id?: string | null;
  full_name?: string;
  // Locales a los que tiene acceso (administrador de local con varios locales)
  branch_ids?: string[];
}

// Nivel restaurante: ve y recorre todos los locales de su restaurante (administrador del restaurante o solo lectura).
// Se mantiene la convención anterior (administrador con restaurante y sin local).
export const isChainLevel = (p?: Profile | null): boolean =>
  !!p && (p.role === 'chain_admin' || p.role === 'viewer' || (p.role === 'branch_admin' && !!p.chain_id && !p.branch_id));

export let CURRENT_RESTAURANT: Restaurant | null = null;

export const setGlobalRestaurant = (r: Restaurant) => {
  CURRENT_RESTAURANT = r;
};

// Added missing PaymentConfig interface for payment gateway settings
export interface PaymentConfig {
  id: string;
  branch_id: string;
  token_cbu: string | null; // Para MP: access token, Para Transferencia: CBU
  key_alias: string | null; // Para MP: public key, Para Transferencia: alias
  user_account: string | null; // Para MP: user ID, Para Transferencia: "Banco|NroCuenta"
  refresh_token?: string | null; // MP OAuth; no exponer en UI
  oauth_connected_at?: string | null;
  token_expires_at?: string | null;
  oauth_test_mode?: boolean | null;
  oauth_requires_reconnect?: boolean | null;
  token_cbu_test?: string | null;
  key_alias_test?: string | null;
  webhook_secret?: string | null; // Reservado; webhook de plataforma usa env MERCADOPAGO_WEBHOOK_SECRET
  /** Comisión Gustati.app en basis points (149 = 1.49%). Solo editable por super_admin. */
  platform_fee_bps?: number | null;
  provider: string;
  is_active: boolean;
  created_at: string;
}

export interface NutritionalTable {
  calories: number;
  protein_g: number;
  total_fat_g: number;
  sat_fat_g: number;
  carbs_g: number;
  sugars_g: number;
  fiber_g: number;
  sodium_mg: number;
}

export interface Category {
  id: string;
  branch_id: string;
  name: string;
  description?: string | null;
  parent_id: string | null;
  sort_order: number;
}

/** Tipo de precio: replace = precio total del producto, add = recargo sobre precio base */
export type VariantPriceType = 'replace' | 'add';

/** individual = elegir una opción, multiple = elegir varias */
export type VariantSelectionType = 'individual' | 'multiple';

export interface VariantOption {
  id: string;
  variant_group_id: string;
  name: string;
  description?: string | null;
  price_type: VariantPriceType;
  price_amount: number;
  sort_order: number;
}

export interface VariantGroup {
  id: string;
  menu_item_id: string;
  name: string;
  selection?: VariantSelectionType;
  max_selection?: number | null;
  required: boolean;
  sort_order: number;
  variant_options?: VariantOption[];
}

export interface MenuSectionHeader {
  id: string;
  branch_id: string;
  category_id: string;
  subcategory_id: string | null;
  title: string;
  sort_order: number;
}

export interface MenuItem {
  id: string;
  branch_id: string;
  category_id: string | null;
  subcategory_id: string | null;
  section_id?: string | null;
  name: string;
  description: string;
  price: number;
  image_url: string;
  dietary_tags: string[];
  customer_customization: {
    ingredientsToAdd: string[];
    ingredientsToRemove: string[];
  };
  nutrition: NutritionalTable;
  is_featured: boolean;
  is_new: boolean;
  is_available: boolean;
  /** Control manual de disponibilidad (toggle). Si stock_quantity tiene valor, al llegar a 0 se pone FALSE. */
  availability?: boolean;
  /** Stock disponible. NULL = no se considera, solo availability. Si tiene valor, cada venta resta 1 y al llegar a 0 se pone availability=FALSE. */
  stock_quantity?: number | null;
  preparation_time_min: number;
  average_rating?: number;
  created_at: Date;
  /** Grupos de variantes (tamaño, salsa, etc.) - cargar con join si el producto tiene variantes */
  variant_groups?: VariantGroup[];
}

/** Mapeo: variant_group_id -> variant_option_id */
export type VariantSelections = Record<string, string>;

export interface OrderItem {
  id: string;
  order_id: string;
  batch_id: string;
  menu_item_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  notes: string | null;
  extras?: string[] | string | null;
  removed_ingredients?: string[] | string | null;
  /** Opciones elegidas: { "variant_group_id": "variant_option_id" } */
  variant_selections?: VariantSelections | null;
  menu_items?: {
    name: string;
  };
}

export interface OrderBatch {
  id: string;
  order_id: string;
  status: 'CREADO' | 'ENVIADO' | 'PREPARANDO' | 'LISTO' | 'SERVIDO';
  created_at: string;
  items: OrderItem[];
}

export interface Order {
  id: string;
  branch_id: string;
  table_id: string;
  guest_name: string | null;
  total_amount: number;
  status: 'ABIERTO' | 'PAGADO';
  created_at: string;
  guest_count: number;
  tables: {
    table_number: string;
  } | null;
  batches: OrderBatch[];
}

export type NewMenuItem = Omit<MenuItem, 'id' | 'created_at' | 'customer_customization'> & {
  ingredientsToAdd: string[];
  ingredientsToRemove: string[];
};

export interface Table {
  id: string;
  branch_id: string;
  table_number: string;
  capacity: number;
  waiter_id: string | null;
  status: 'Libre' | 'Ocupada';
  created_at?: string;
}