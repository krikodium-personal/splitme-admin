import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { supabase } from '../supabase';
import './PlanPicker.css';

export type PlanOption = { id: string; name: string; active: boolean };

type Props = {
  chainId: string;
  chainName: string;
  /** Planes y plan actual ya cargados (lista de restaurantes). Sin ellos, el selector los busca solo. */
  planes?: PlanOption[];
  planId?: string | null;
  onChanged?: (planId: string | null) => void;
  onOpenChange?: (abierto: boolean) => void;
  onError?: (mensaje: string) => void;
};

/** Etiqueta con el plan del restaurante; al tocarla, menú para cambiarlo al instante (solo super admin). */
const PlanPicker: React.FC<Props> = ({ chainId, chainName, planes: planesProp, planId: planIdProp, onChanged, onOpenChange, onError }) => {
  const [planesPropios, setPlanesPropios] = useState<PlanOption[]>([]);
  const [planPropio, setPlanPropio] = useState<string | null>(null);
  const [cargado, setCargado] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const autonomo = planesProp === undefined;
  const planes = planesProp ?? planesPropios;
  const planId = autonomo ? planPropio : (planIdProp ?? null);

  useEffect(() => {
    if (!autonomo) return;
    let vivo = true;
    const db = supabase as any;
    Promise.all([
      db.from('plans').select('id, name, active').order('sort_order').order('name'),
      db.from('chain_accounts').select('plan_id').eq('chain_id', chainId).maybeSingle(),
    ]).then(([pl, ca]: any[]) => {
      if (!vivo) return;
      setPlanesPropios(pl.data || []);
      setPlanPropio(ca.data?.plan_id ?? null);
      setCargado(true);
    });
    return () => { vivo = false; };
  }, [autonomo, chainId]);

  const abrir = (v: boolean) => { setAbierto(v); onOpenChange?.(v); };

  useEffect(() => {
    if (!abierto) return;
    const cerrar = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !raiz.current?.contains(e.target as Node)) abrir(false);
    };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', cerrar);
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', cerrar); };
    // eslint-disable-next-line
  }, [abierto]);

  const elegir = async (nuevo: string | null) => {
    abrir(false);
    if ((planId || null) === nuevo) return;
    setGuardando(true);
    const hoy = new Date();
    const fila = { chain_id: chainId, plan_id: nuevo, plan_since: nuevo ? hoy.toISOString().slice(0, 10) : null, updated_at: hoy.toISOString() };
    const { error } = await (supabase as any).from('chain_accounts').upsert(fila, { onConflict: 'chain_id' });
    setGuardando(false);
    if (error) { onError?.(error.message || 'No se pudo cambiar el plan.'); return; }
    if (autonomo) setPlanPropio(nuevo);
    onChanged?.(nuevo);
  };

  const listo = !autonomo || cargado;
  const actual = planes.find(p => p.id === planId);
  const opciones: PlanOption[] = [...planes.filter(p => p.active || p.id === planId), { id: '', name: 'Sin plan', active: true }];

  return (
    <div ref={raiz} className="gd-plan-pick" onClick={e => e.stopPropagation()}>
      <button
        type="button"
        className={`gd-plan-chip${actual || !listo ? '' : ' is-none'}`}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-label={`Plan de ${chainName}: ${actual?.name || 'sin plan'}. Cambiar plan`}
        disabled={guardando || !listo}
        onClick={() => abrir(!abierto)}
      >
        {!listo ? 'Plan…' : guardando ? 'Guardando…' : actual ? `Plan ${actual.name}` : 'Sin plan'}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {abierto && (
        <ul className="gd-plan-menu" role="menu" aria-label={`Planes para ${chainName}`}>
          {opciones.map(p => {
            const sel = (planId || '') === p.id;
            return (
              <li key={p.id || 'none'} role="none">
                <button type="button" role="menuitemradio" aria-checked={sel} onClick={() => elegir(p.id || null)}>
                  <span>{p.id ? `Plan ${p.name}` : p.name}</span>
                  {sel && <Check size={16} aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default PlanPicker;
