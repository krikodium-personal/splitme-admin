import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Save, Plus, Trash2, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../supabase';
import '../pages/dashboard.css';
import {
  DEFAULT_TIER_DRAFTS,
  PlatformFeeTier,
  calendarMonthBounds,
  formatArs,
  formatFeePercent,
  resolveFeeTier,
} from '../lib/platformFee';

type Props = {
  /** null = tramos globales */
  chainId?: string | null;
  editable?: boolean;
  title?: string;
  subtitle?: string;
};

const emptyTier = (): PlatformFeeTier => ({
  sort_order: 1,
  fee_bps: 0,
  min_transactions: 0,
  min_sales_amount: 0,
  label: '',
});

export const PlatformFeePanel: React.FC<Props> = ({
  chainId = null,
  editable = false,
  title = 'Comisión Gustati.app',
  subtitle = 'Liquidación aparte con el restaurante. No se descuenta en Mercado Pago.',
}) => {
  const [tiers, setTiers] = useState<PlatformFeeTier[]>([]);
  const [source, setSource] = useState<'chain' | 'global' | 'none'>('none');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmGlobal, setConfirmGlobal] = useState(false);
  const [quitar, setQuitar] = useState<number | null>(null);
  const [borrador, setBorrador] = useState(false);
  const firma = (ts: PlatformFeeTier[]) => JSON.stringify(ts.map(t => [Number(t.fee_bps) || 0, Number(t.min_transactions) || 0, Number(t.min_sales_amount) || 0, (t.label || '').trim()]));
  const [guardado, setGuardado] = useState('');
  const [txCount, setTxCount] = useState(0);
  const [salesAmount, setSalesAmount] = useState(0);

  const { start, end } = useMemo(() => calendarMonthBounds(), []);
  const monthLabel = start.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });

  const activeTier = tiers;
  const resolved = resolveFeeTier(activeTier, txCount, salesAmount);
  const estimatedFee = salesAmount * ((resolved?.fee_bps || 0) / 10000);

  const load = async () => {
    setLoading(true);
    setBorrador(false);
    setMessage(null);
    try {
      let used: PlatformFeeTier[] = [];
      let src: 'chain' | 'global' | 'none' = 'none';

      if (chainId) {
        const { data: own, error: ownErr } = await supabase
          .from('platform_fee_tiers')
          .select('*')
          .eq('chain_id', chainId)
          .order('sort_order');
        if (ownErr) throw ownErr;
        if (own && own.length > 0) {
          used = own;
          src = 'chain';
        }
      }

      if (used.length === 0) {
        const { data: global, error: gErr } = await supabase
          .from('platform_fee_tiers')
          .select('*')
          .is('chain_id', null)
          .order('sort_order');
        if (gErr) throw gErr;
        used = global || [];
        src = used.length ? 'global' : 'none';
      }

      setTiers(used);
      setGuardado(firma(used));
      setSource(src);

      if (chainId) {
        // El volumen es el de todos los locales de la cadena
        const { data: locales, error: lErr } = await supabase.from('branches').select('id').eq('chain_id', chainId);
        if (lErr) throw lErr;
        const ids = (locales || []).map((l: any) => l.id);
        const { data: orders, error: oErr } = ids.length
          ? await supabase.from('orders').select('id, order_guest_charges(amount, status, paid_at)').in('branch_id', ids)
          : { data: [] as any[], error: null };
        if (oErr) throw oErr;
        let count = 0;
        let sales = 0;
        for (const order of orders || []) {
          const charges = (order as any).order_guest_charges || [];
          for (const charge of charges) {
            if (charge.status !== 'paid' || !charge.paid_at) continue;
            const paidAt = new Date(charge.paid_at).getTime();
            if (paidAt >= start.getTime() && paidAt < end.getTime()) {
              count += 1;
              sales += Number(charge.amount || 0);
            }
          }
        }
        setTxCount(count);
        setSalesAmount(sales);
      } else {
        setTxCount(0);
        setSalesAmount(0);
      }
    } catch (err: any) {
      console.error(err);
      setMessage({ type: 'error', text: err?.message || 'No se pudieron cargar los tramos.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainId]);

  const updateTier = (index: number, patch: Partial<PlatformFeeTier>) => {
    setTiers(prev => prev.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  };

  const addTier = () => {
    setTiers(prev => [
      ...prev,
      {
        ...emptyTier(),
        sort_order: (prev[prev.length - 1]?.sort_order || 0) + 1,
        chain_id: chainId,
      },
    ]);
  };

  const removeTier = (index: number) => {
    setTiers(prev => prev.filter((_, i) => i !== index).map((t, i) => ({ ...t, sort_order: i + 1 })));
  };

  const resetToDefaults = () => {
    setTiers(DEFAULT_TIER_DRAFTS.map((t, i) => ({
      ...t,
      sort_order: i + 1,
      chain_id: chainId,
    })));
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      // Borrar tramos del scope y reinsertar
      let del = supabase.from('platform_fee_tiers').delete();
      del = chainId
        ? del.eq('chain_id', chainId)
        : del.is('chain_id', null);
      const { error: delErr } = await del;
      if (delErr) throw delErr;

      const payload = tiers.map((t, i) => ({
        chain_id: chainId,
        sort_order: i + 1,
        fee_bps: Math.min(10000, Math.max(0, Math.round(Number(t.fee_bps) || 0))),
        min_transactions: Math.max(0, Math.round(Number(t.min_transactions) || 0)),
        min_sales_amount: Math.max(0, Number(t.min_sales_amount) || 0),
        label: (t.label || '').trim() || null,
        updated_at: new Date().toISOString(),
      }));

      if (payload.length > 0) {
        const { error: insErr } = await supabase.from('platform_fee_tiers').insert(payload);
        if (insErr) throw insErr;
      }

      setMessage({ type: 'success', text: 'Tramos guardados.' });
      await load();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Error al guardar.' });
    } finally {
      setSaving(false);
    }
  };

  const useGlobalForChain = async () => {
    if (!chainId) return;
    setConfirmGlobal(false);
    setSaving(true);
    try {
      const { error } = await supabase
        .from('platform_fee_tiers')
        .delete()
        .eq('chain_id', chainId);
      if (error) throw error;
      setMessage({ type: 'success', text: 'Este restaurante vuelve a usar los tramos globales.' });
      await load();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'No se pudo volver a globales.' });
    } finally {
      setSaving(false);
    }
  };

  const copyGlobalToChain = async () => {
    if (!chainId) return;
    const { data: global, error } = await supabase
      .from('platform_fee_tiers')
      .select('*')
      .is('chain_id', null)
      .order('sort_order');
    if (error) {
      setMessage({ type: 'error', text: error.message });
      return;
    }
    setTiers((global || []).map((t, i) => ({
      ...t,
      id: undefined,
      chain_id: chainId,
      sort_order: i + 1,
    })));
    setSource('chain');
    setBorrador(true);
    setMessage({ type: 'success', text: 'Se copiaron los tramos globales como punto de partida. Ajústalos y guarda para activar el acuerdo propio.' });
  };

  if (loading) {
    return (
      <div className="gdash">
        <section className="gd-card" aria-busy="true">
          <div className="gd-skel gd-skel-lg" aria-hidden="true" />
          <p className="gd-muted">Cargando comisión...</p>
        </section>
      </div>
    );
  }

  const sourceLabel = source === 'chain' ? 'Acuerdo propio de este restaurante' : source === 'global' ? 'Globales de la plataforma' : 'Sin definir';

  const soloGlobal = !!chainId && source === 'global';
  const alternarPropias = () => {
    if (source === 'global') copyGlobalToChain();
    else if (borrador) load();
    else setConfirmGlobal(true);
  };

  return (
    <div className="gdash">
      <section className="gd-card" aria-labelledby="gd-fee-title">
        <div className="gd-fee-head">
          <div>
            <h2 id="gd-fee-title" className="gd-heading">{title}</h2>
            <p className="gd-muted">{subtitle}</p>
          </div>
          {chainId && !soloGlobal && (
            <div>
              <p className="gd-muted">Mes en curso</p>
              <p style={{ textTransform: 'capitalize', fontWeight: 500 }}>{monthLabel}</p>
            </div>
          )}
        </div>

        {chainId && editable && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              role="switch"
              aria-checked={!soloGlobal}
              aria-label="Comisiones propias para este restaurante"
              onClick={alternarPropias}
              disabled={saving}
              style={{ width: 44, height: 24, borderRadius: 999, border: 0, padding: 2, cursor: 'pointer', background: soloGlobal ? 'var(--gd-border, #d9cfc2)' : '#c2561a', transition: 'background .2s', display: 'flex', alignItems: 'center', justifyContent: soloGlobal ? 'flex-start' : 'flex-end' }}
            >
              <span style={{ width: 20, height: 20, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.25)' }} />
            </button>
            <span style={{ fontWeight: 500 }}>Comisiones propias para este restaurante</span>
          </div>
        )}

        {soloGlobal && (
          <p className="gd-muted">
            {editable
              ? 'Este restaurante usa las comisiones generales de la plataforma. Activa las comisiones propias si tienen un acuerdo distinto.'
              : 'Tu restaurante usa las comisiones generales de la plataforma.'}
          </p>
        )}

        {!soloGlobal && (<>
        {chainId && (
          <dl className="gd-strip">
            <Stat label="Transacciones pagadas" value={String(txCount)} />
            <Stat label="Ventas pagadas" value={formatArs(salesAmount)} />
            <Stat
              label="Tramo actual"
              value={resolved ? formatFeePercent(resolved.fee_bps) : 'Sin tramo'}
              hint={resolved?.label || undefined}
            />
            <Stat label="Fee estimado del mes" value={formatArs(estimatedFee)} hint="Ventas × % del tramo" />
          </dl>
        )}

        <p className="gd-muted">
          Fuente de tramos: <strong style={{ color: 'var(--gd-text)', fontWeight: 500 }}>{sourceLabel}</strong>.
          {' '}Regla: el % del mes es plano; se elige el tramo más alto alcanzado por transacciones <strong style={{ color: 'var(--gd-text)', fontWeight: 500 }}>o</strong> ventas.
        </p>

        <div className="gd-fee-wrap">
          <table className="gd-fee-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Desde tx</th>
                <th scope="col">Desde ventas (ARS)</th>
                <th scope="col">Fee (bps)</th>
                <th scope="col">%</th>
                <th scope="col">Etiqueta</th>
                {editable && <th scope="col"><span className="sr-only">Quitar</span></th>}
              </tr>
            </thead>
            <tbody>
              {tiers.map((tier, index) => {
                const isActive = resolved?.sort_order === tier.sort_order && resolved?.fee_bps === tier.fee_bps;
                return (
                  <tr key={tier.id || index} data-active={isActive}>
                    <td className="gd-muted">{index + 1}</td>
                    <td>
                      {editable ? (
                        <input
                          type="number"
                          min={0}
                          aria-label={`Tramo ${index + 1}, desde transacciones`}
                          value={tier.min_transactions}
                          onChange={e => updateTier(index, { min_transactions: Number(e.target.value) || 0 })}
                          className="gd-input gd-w-tx"
                        />
                      ) : (
                        <span>{tier.min_transactions.toLocaleString('es-AR')}</span>
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <input
                          type="number"
                          min={0}
                          aria-label={`Tramo ${index + 1}, desde ventas`}
                          value={tier.min_sales_amount}
                          onChange={e => updateTier(index, { min_sales_amount: Number(e.target.value) || 0 })}
                          className="gd-input gd-w-ars"
                        />
                      ) : (
                        <span>{formatArs(Number(tier.min_sales_amount))}</span>
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          aria-label={`Tramo ${index + 1}, fee en puntos básicos`}
                          value={tier.fee_bps}
                          onChange={e => updateTier(index, { fee_bps: Number(e.target.value) || 0 })}
                          className="gd-input gd-w-bps"
                        />
                      ) : (
                        <span>{tier.fee_bps}</span>
                      )}
                    </td>
                    <td style={{ fontWeight: 500 }}>{formatFeePercent(tier.fee_bps)}</td>
                    <td>
                      {editable ? (
                        <input
                          type="text"
                          aria-label={`Tramo ${index + 1}, etiqueta`}
                          value={tier.label || ''}
                          onChange={e => updateTier(index, { label: e.target.value })}
                          className="gd-input gd-w-label"
                        />
                      ) : (
                        <span className="gd-muted">{tier.label || '-'}</span>
                      )}
                    </td>
                    {editable && (
                      <td>
                        <button type="button" className="gd-btn gd-btn-icon" style={{ color: '#e11d48' }} onClick={() => setQuitar(index)} aria-label={`Quitar tramo ${index + 1}`}>
                          <Trash2 size={16} color="#e11d48" style={{ color: '#e11d48', stroke: '#e11d48' }} aria-hidden="true" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {tiers.length === 0 && (
                <tr>
                  <td colSpan={editable ? 7 : 6} className="gd-muted" style={{ textAlign: 'center', padding: 32 }}>
                    No hay tramos definidos.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {editable && (
          <div className="gd-fee-actions">
            <button type="button" onClick={addTier} className="gd-btn">
              <Plus size={16} aria-hidden="true" /> Tramo
            </button>
            <button type="button" onClick={resetToDefaults} className="gd-btn">
              <RefreshCw size={16} aria-hidden="true" /> Valores por defecto 0,5% / 0,4% / 0,3%
            </button>
            <button type="button" onClick={save} disabled={saving || (!borrador && firma(tiers) === guardado)} className="gd-btn gd-btn-primary gd-push">
              {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              Guardar tramos
            </button>
          </div>
        )}

        </>)}

        {quitar !== null && (
          <div className="gd-msg" data-kind="error" role="alertdialog" aria-label="Confirmar borrado">
            <AlertCircle size={20} aria-hidden="true" />
            <p>¿Quitar el tramo {quitar + 1}? Se aplica al guardar los tramos.</p>
            <button type="button" className="gd-btn" onClick={() => setQuitar(null)}>Cancelar</button>
            <button type="button" className="gd-btn gd-btn-primary" style={{ background: '#e11d48', borderColor: '#e11d48' }} onClick={() => { removeTier(quitar); setQuitar(null); }}>Sí, quitar</button>
          </div>
        )}

        {confirmGlobal && (
          <div className="gd-msg" data-kind="error" role="alertdialog" aria-label="Confirmar">
            <AlertCircle size={20} aria-hidden="true" />
            <p>Se borrará el acuerdo propio de este restaurante y pasará a los tramos globales.</p>
            <button type="button" className="gd-btn" onClick={() => setConfirmGlobal(false)}>Cancelar</button>
            <button type="button" className="gd-btn gd-btn-primary" onClick={useGlobalForChain}>Sí, volver a globales</button>
          </div>
        )}

        {message && (
          <div className="gd-msg" data-kind={message.type} role={message.type === 'error' ? 'alert' : 'status'}>
            {message.type === 'success' ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertCircle size={20} aria-hidden="true" />}
            <p>{message.text}</p>
          </div>
        )}
      </section>
    </div>
  );
};

const Stat = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div>
    <dt>{label}</dt>
    <dd className="gd-display">{value}</dd>
    {hint && <dd className="gd-hint">{hint}</dd>}
  </div>
);

export default PlatformFeePanel;
