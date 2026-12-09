/** Motivos para quitar un producto de un pedido y los mensajes que se arman para el comensal y el mesero. */
export type RemovalReasonCode = 'sin_stock' | 'falta_ingrediente' | 'error_pedido' | 'cocina_no_puede' | 'otro';

export interface RemovalReason {
  code: RemovalReasonCode;
  label: string;
}

export const REMOVAL_REASONS: RemovalReason[] = [
  { code: 'sin_stock', label: 'Sin stock del producto' },
  { code: 'falta_ingrediente', label: 'Falta un ingrediente' },
  { code: 'error_pedido', label: 'Error en el pedido' },
  { code: 'cocina_no_puede', label: 'La cocina no puede prepararlo ahora' },
  { code: 'otro', label: 'Otro motivo' },
];

export interface RemovalSelection {
  code: RemovalReasonCode;
  /** Texto libre; obligatorio cuando el motivo es «otro». */
  text?: string;
}

const clean = (s?: string) => (s || '').trim().replace(/[.\s]+$/, '');

/** Mensaje para el comensal (tuteo neutro). */
export function guestMessage(sel: RemovalSelection, item: string): string {
  switch (sel.code) {
    case 'sin_stock':
      return `Lo sentimos, «${item}» se quedó sin stock y lo quitamos de tu pedido. Puedes elegir otra opción de la carta.`;
    case 'falta_ingrediente':
      return `Nos falta un ingrediente para preparar «${item}», por eso lo quitamos de tu pedido. Disculpa las molestias; puedes elegir otro plato.`;
    case 'error_pedido':
      return `Quitamos «${item}» de tu pedido por un error. Si lo quieres, puedes pedirlo de nuevo.`;
    case 'cocina_no_puede':
      return `En este momento la cocina no puede preparar «${item}», por eso lo quitamos de tu pedido. Disculpa las molestias.`;
    default:
      return `Quitamos «${item}» de tu pedido: ${clean(sel.text)}.`;
  }
}

/** Mensaje para el mesero. */
export function waiterMessage(sel: RemovalSelection, item: string, mesa: number | null, guest?: string | null): string {
  const motivo =
    sel.code === 'otro' ? clean(sel.text)
    : REMOVAL_REASONS.find(r => r.code === sel.code)!.label.toLowerCase();
  const de = guest ? ` de ${guest}` : '';
  return `Mesa ${mesa ?? '?'}: se quitó «${item}»${de} del pedido (${motivo}). Avisa al comensal si hace falta.`;
}
