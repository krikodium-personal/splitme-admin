import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { supabase } from '../supabase';

type Feature = 'promotions' | 'surveys' | 'payments';

const TEXTO: Record<Feature, string> = {
  promotions: 'Las promociones no están incluidas en el plan {plan}: puedes prepararlas, pero los comensales no las ven ni se aplican hasta pasar al plan Completo.',
  surveys: 'La encuesta a los comensales no está incluida en el plan {plan}: no se piden opiniones nuevas. Pasa al plan Completo para activarla.',
  payments: 'Pagar y dividir la cuenta desde la mesa no está incluido en el plan {plan}: los comensales le piden la cuenta al mesero.',
};

/** Aviso cuando el plan de la cadena no incluye una función. Sin plan asignado no muestra nada (todo habilitado). */
const PlanFeatureNotice: React.FC<{ chainId?: string | null; feature: Feature }> = ({ chainId, feature }) => {
  const [plan, setPlan] = useState<string | null>(null);
  useEffect(() => {
    if (!chainId) { setPlan(null); return; }
    let vivo = true;
    (supabase as any).rpc('chain_plan_features', { p_chain: chainId }).then(({ data }: any) => {
      if (vivo) setPlan(data && data[feature] === false ? (data.plan || 'actual') : null);
    });
    return () => { vivo = false; };
  }, [chainId, feature]);
  if (!plan) return null;
  return (
    <div role="status" className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-2xl text-sm text-amber-800 flex gap-3 items-start">
      <Lock size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
      <p>{TEXTO[feature].replace('{plan}', plan)}</p>
    </div>
  );
};

export default PlanFeatureNotice;
