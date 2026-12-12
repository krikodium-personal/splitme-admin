/** Precio mensual de un plan según la cantidad de locales de la cadena. */
export type PlanPrecio = {
  aConvenir: boolean;
  locales: number;          // locales que se cobran (al menos el mínimo del plan)
  porLocal: number | null;  // precio por local ya con descuento
  descuentoPct: number;
  mensual: number | null;
  anual: number | null;     // total por 12 meses con el descuento anual
  creditosMes: number;
};

export function precioPlan(plan: any, localesCadena: number): PlanPrecio {
  const minimo = Math.max(1, Number(plan?.min_locations) || 1);
  const locales = Math.max(minimo, localesCadena || 1);
  const porLocalBase = plan?.price_monthly == null ? null : Number(plan.price_monthly);
  const desde = Number(plan?.quote_from_locations) || 0;
  const aConvenir = porLocalBase == null || (desde > 0 && locales >= desde);
  const tramos = (Array.isArray(plan?.volume_discounts) ? plan.volume_discounts : [])
    .filter((d: any) => locales >= Number(d.min_locations))
    .sort((a: any, b: any) => Number(b.min_locations) - Number(a.min_locations));
  const descuentoPct = tramos.length ? Number(tramos[0].pct) || 0 : 0;
  const multiplica = plan?.per_location !== false ? locales : 1;
  const porLocal = porLocalBase == null ? null : porLocalBase * (1 - descuentoPct / 100);
  const mensual = aConvenir || porLocal == null ? null : Math.round(porLocal * multiplica);
  const anualPct = Number(plan?.annual_discount_pct) || 0;
  return {
    aConvenir,
    locales,
    porLocal,
    descuentoPct,
    mensual,
    anual: mensual == null || anualPct <= 0 ? null : Math.round(mensual * 12 * (1 - anualPct / 100)),
    creditosMes: (Number(plan?.included_credits) || 0) * (plan?.per_location !== false ? Math.max(1, localesCadena || 1) : 1),
  };
}
