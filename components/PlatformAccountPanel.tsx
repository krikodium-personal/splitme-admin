import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { supabase } from '../supabase';
import '../pages/dashboard.css';

const db: any = supabase;
type Msg = { type: 'success' | 'error'; text: string } | null;

const Aviso = ({ m }: { m: Msg }) => m ? (
  <div className="gd-msg" data-kind={m.type} role={m.type === 'error' ? 'alert' : 'status'}>
    {m.type === 'success' ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertCircle size={20} aria-hidden="true" />}
    <p>{m.text}</p>
  </div>
) : null;

const Campo: React.FC<{ label: string; children: React.ReactNode; width?: number | string }> = ({ label, children, width }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, width, flex: width ? undefined : 1, minWidth: 140 }}>
    <span className="gd-muted">{label}</span>
    {children}
  </label>
);

// Descuentos por volumen: «3:10, 6:15» = 10% desde 3 locales, 15% desde 6.
const descuentosATexto = (v: any) => (Array.isArray(v) ? v : []).map((d: any) => `${d.min_locations}:${d.pct}`).join(', ');
const textoADescuentos = (t: string) => String(t || '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).map(s => {
  const [a, b] = s.split(':').map(x => Number(String(x).replace(',', '.').replace('%', '').trim()));
  return { min_locations: Math.round(a), pct: b };
}).filter(d => d.min_locations > 0 && d.pct > 0 && d.pct < 100).sort((x, y) => x.min_locations - y.min_locations);
const entero = (v: any, min = 0) => (v === '' || v == null ? null : Math.max(min, Math.round(Number(v) || 0)));

/** Planes, paquetes de crédito de IA y valor del crédito. Solo super admin. */
const PlatformAccountPanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState<any[]>([]);
  const [packs, setPacks] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [rates, setRates] = useState<any[]>([]);
  const [quitar, setQuitar] = useState<{ tipo: 'plan' | 'pack'; i: number } | null>(null);
  const [msgPlans, setMsgPlans] = useState<Msg>(null);
  const [msgPacks, setMsgPacks] = useState<Msg>(null);
  const [msgSet, setMsgSet] = useState<Msg>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const [a, b, c, d]: any[] = await Promise.all([
      db.from('plans').select('*').order('sort_order').order('name'),
      db.from('ai_credit_packages').select('*').order('sort_order').order('credits'),
      db.from('ai_settings').select('*').eq('id', true).single(),
      db.from('ai_model_rates').select('*').order('model'),
    ]);
    setPlans((a.data || []).map((p: any) => ({ ...p, featuresText: (p.features || []).join('\n'), discountsText: descuentosATexto(p.volume_discounts) })));
    setPacks(b.data || []);
    setSettings(c.data || null);
    setRates(d.data || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const upd = <T,>(set: React.Dispatch<React.SetStateAction<T[]>>, i: number, patch: Partial<T>) => set(prev => prev.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const savePlans = async () => {
    if (plans.some(p => !String(p.name || '').trim())) { setMsgPlans({ type: 'error', text: 'Cada plan necesita un nombre.' }); return; }
    setBusy('plans'); setMsgPlans(null);
    const filas = plans.map((p, i) => ({
      ...(p.id ? { id: p.id } : {}),
      name: p.name.trim(), description: (p.description || '').trim() || null,
      price_monthly: p.price_monthly === '' || p.price_monthly == null ? null : Number(p.price_monthly),
      price_monthly_usd: p.price_monthly_usd === '' || p.price_monthly_usd == null ? null : Number(p.price_monthly_usd),
      currency: 'ARS', active: p.active !== false, sort_order: i,
      features: String(p.featuresText || '').split('\n').map((s: string) => s.trim()).filter(Boolean),
      included_credits: entero(p.included_credits) ?? 0,
      per_location: p.per_location !== false,
      min_locations: entero(p.min_locations, 1) ?? 1,
      quote_from_locations: entero(p.quote_from_locations, 1),
      volume_discounts: textoADescuentos(p.discountsText),
      annual_discount_pct: Math.min(99, Math.max(0, Number(p.annual_discount_pct) || 0)),
      includes_payments: p.includes_payments !== false,
      includes_promotions: p.includes_promotions !== false,
      includes_surveys: p.includes_surveys !== false,
      price_note: (p.price_note || '').trim() || null,
    }));
    const { error } = await db.from('plans').upsert(filas);
    setBusy(null);
    if (error) { setMsgPlans({ type: 'error', text: error.message }); return; }
    setMsgPlans({ type: 'success', text: 'Planes guardados.' });
    load();
  };

  const savePacks = async () => {
    if (packs.some(p => !String(p.name || '').trim() || !(Number(p.credits) > 0))) { setMsgPacks({ type: 'error', text: 'Cada paquete necesita nombre y una cantidad de créditos mayor a cero.' }); return; }
    setBusy('packs'); setMsgPacks(null);
    const filas = packs.map((p, i) => ({
      ...(p.id ? { id: p.id } : {}),
      name: p.name.trim(), credits: Number(p.credits), price: Number(p.price) || 0,
      price_usd: p.price_usd === '' || p.price_usd == null ? null : Number(p.price_usd),
      currency: 'ARS', active: p.active !== false, sort_order: i,
    }));
    const { error } = await db.from('ai_credit_packages').upsert(filas);
    setBusy(null);
    if (error) { setMsgPacks({ type: 'error', text: error.message }); return; }
    setMsgPacks({ type: 'success', text: 'Paquetes guardados.' });
    load();
  };

  const saveSettings = async () => {
    if (!settings) return;
    setBusy('set'); setMsgSet(null);
    const r1 = await db.from('ai_settings').update({
      mode: settings.mode, tokens_per_credit: Math.max(1, Math.round(Number(settings.tokens_per_credit) || 1000)),
      cost_markup_pct: Math.max(0, Number(settings.cost_markup_pct) || 0),
      credit_usd_value: Number(settings.credit_usd_value) > 0 ? Number(settings.credit_usd_value) : 0.001,
      purchased_expiry_months: Math.max(1, Math.round(Number(settings.purchased_expiry_months) || 12)),
      low_balance_threshold: Math.max(0, Number(settings.low_balance_threshold) || 0),
      updated_at: new Date().toISOString(),
    }).eq('id', true);
    const r2 = r1.error ? r1 : await db.from('ai_model_rates').upsert(rates.map(r => ({
      model: r.model, input_per_mtok: Number(r.input_per_mtok) || 0, cache_write_per_mtok: Number(r.cache_write_per_mtok) || 0,
      cache_read_per_mtok: Number(r.cache_read_per_mtok) || 0, output_per_mtok: Number(r.output_per_mtok) || 0,
    })));
    setBusy(null);
    if (r2.error) { setMsgSet({ type: 'error', text: r2.error.message }); return; }
    setMsgSet({ type: 'success', text: 'Valor del crédito guardado. Aplica a los próximos usos.' });
    load();
  };

  const confirmarQuitar = async () => {
    if (!quitar) return;
    const { tipo, i } = quitar;
    const fila = tipo === 'plan' ? plans[i] : packs[i];
    setQuitar(null);
    if (fila?.id) {
      const { error } = await db.from(tipo === 'plan' ? 'plans' : 'ai_credit_packages').delete().eq('id', fila.id);
      if (error) { (tipo === 'plan' ? setMsgPlans : setMsgPacks)({ type: 'error', text: error.message }); return; }
      (tipo === 'plan' ? setMsgPlans : setMsgPacks)({ type: 'success', text: tipo === 'plan' ? 'Plan eliminado. Los restaurantes que lo tenían quedan sin plan.' : 'Paquete eliminado.' });
      load();
    } else {
      (tipo === 'plan' ? setPlans : setPacks)((prev: any[]) => prev.filter((_, k) => k !== i));
    }
  };

  if (loading) return <div className="gdash"><section className="gd-card"><Loader2 className="animate-spin" aria-label="Cargando" /></section></div>;

  const estimado = settings && settings.mode === 'cost'
    ? `Ejemplo: una conversación típica del asistente (costo de US$ 0,004 para Gustati) se cobra ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format((0.004 * (1 + Number(settings.cost_markup_pct || 0) / 100)) / (Number(settings.credit_usd_value) || 0.001))} créditos.`
    : settings ? `Ejemplo: una conversación típica del asistente (unos 57.000 tokens) se cobra ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(57000 / (Number(settings.tokens_per_credit) || 1000))} créditos.` : '';

  return (
    <>
      {quitar && (
        <div className="gd-msg" data-kind="error" role="alertdialog" aria-label="Confirmar borrado">
          <AlertCircle size={20} aria-hidden="true" />
          <p>¿Eliminar {quitar.tipo === 'plan' ? `el plan «${plans[quitar.i]?.name || 'nuevo'}»` : `el paquete «${packs[quitar.i]?.name || 'nuevo'}»`}?</p>
          <button type="button" className="gd-btn" onClick={() => setQuitar(null)}>Cancelar</button>
          <button type="button" className="gd-btn gd-btn-primary" style={{ background: '#e11d48', borderColor: '#e11d48' }} onClick={confirmarQuitar}>Sí, eliminar</button>
        </div>
      )}

      <div className="gdash">
        <section className="gd-card" aria-labelledby="pa-planes">
          <div>
            <h2 id="pa-planes" className="gd-heading">Planes de Gustati</h2>
            <p className="gd-muted">Los planes que se pueden asignar a cada restaurante desde su «Mi cuenta».</p>
          </div>
          {plans.map((p, i) => (
            <div key={p.id || `n${i}`} style={{ border: '1px solid var(--gd-line)', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <Campo label="Nombre"><input className="gd-input" value={p.name || ''} onChange={e => upd(setPlans, i, { name: e.target.value })} /></Campo>
                <Campo label="Precio mensual en pesos" width={180}><input className="gd-input" type="number" min={0} value={p.price_monthly ?? ''} onChange={e => upd(setPlans, i, { price_monthly: e.target.value })} placeholder="A convenir" /></Campo>
                <Campo label="En dólares (exterior)" width={170}><input className="gd-input" type="number" min={0} step="0.01" value={p.price_monthly_usd ?? ''} onChange={e => upd(setPlans, i, { price_monthly_usd: e.target.value })} placeholder="A convenir" /></Campo>
              </div>
              <Campo label="Descripción"><input className="gd-input" value={p.description || ''} onChange={e => upd(setPlans, i, { description: e.target.value })} /></Campo>
              <Campo label="Qué incluye (una línea por ítem)"><textarea className="gd-input" rows={3} value={p.featuresText || ''} onChange={e => upd(setPlans, i, { featuresText: e.target.value })} /></Campo>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <Campo label="Aclaración del precio" width={150}><input className="gd-input" value={p.price_note || ''} onChange={e => upd(setPlans, i, { price_note: e.target.value })} placeholder="+ IVA" /></Campo>
                <Campo label="Créditos de IA por local por mes" width={210}><input className="gd-input" type="number" min={0} value={p.included_credits ?? 0} onChange={e => upd(setPlans, i, { included_credits: e.target.value })} /></Campo>
                <Campo label="Mínimo de locales" width={140}><input className="gd-input" type="number" min={1} value={p.min_locations ?? 1} onChange={e => upd(setPlans, i, { min_locations: e.target.value })} /></Campo>
                <Campo label="A convenir desde (locales)" width={190}><input className="gd-input" type="number" min={1} value={p.quote_from_locations ?? ''} onChange={e => upd(setPlans, i, { quote_from_locations: e.target.value })} placeholder="Sin límite" /></Campo>
                <Campo label="Descuento por locales (locales:%)" width={230}><input className="gd-input" value={p.discountsText || ''} onChange={e => upd(setPlans, i, { discountsText: e.target.value })} placeholder="3:10, 6:15" /></Campo>
                <Campo label="Descuento pago anual (%)" width={180}><input className="gd-input" type="number" min={0} max={99} value={p.annual_discount_pct ?? 0} onChange={e => upd(setPlans, i, { annual_discount_pct: e.target.value })} /></Campo>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={p.per_location !== false} onChange={e => upd(setPlans, i, { per_location: e.target.checked })} /> El precio es por local</label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={p.includes_payments !== false} onChange={e => upd(setPlans, i, { includes_payments: e.target.checked })} /> Incluye pagos en la mesa (cobra comisión)</label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={p.includes_promotions !== false} onChange={e => upd(setPlans, i, { includes_promotions: e.target.checked })} /> Incluye promociones</label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={p.includes_surveys !== false} onChange={e => upd(setPlans, i, { includes_surveys: e.target.checked })} /> Incluye encuesta a comensales</label>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={p.active !== false} onChange={e => upd(setPlans, i, { active: e.target.checked })} /> Disponible para asignar</label>
                <button type="button" className="gd-btn gd-btn-icon" onClick={() => setQuitar({ tipo: 'plan', i })} aria-label={`Eliminar plan ${p.name || i + 1}`}><Trash2 size={16} color="#e11d48" aria-hidden="true" /></button>
              </div>
            </div>
          ))}
          {plans.length === 0 && <p className="gd-muted">Todavía no hay planes.</p>}
          <Aviso m={msgPlans} />
          <div className="gd-fee-actions">
            <button type="button" className="gd-btn" onClick={() => setPlans(p => [...p, { name: '', currency: 'ARS', active: true, featuresText: '', discountsText: '', per_location: true, includes_payments: true, includes_promotions: true, includes_surveys: true, included_credits: 0, min_locations: 1, annual_discount_pct: 0 }])}><Plus size={16} aria-hidden="true" /> Plan</button>
            <button type="button" className="gd-btn gd-btn-primary gd-push" onClick={savePlans} disabled={busy === 'plans'}>{busy === 'plans' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />} Guardar planes</button>
          </div>
        </section>

        <section className="gd-card" aria-labelledby="pa-packs">
          <div>
            <h2 id="pa-packs" className="gd-heading">Paquetes de créditos de IA</h2>
            <p className="gd-muted">Lo que pueden comprar los restaurantes para el asistente de comidas y los reportes con IA.</p>
          </div>
          {packs.map((p, i) => (
            <div key={p.id || `n${i}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
              <Campo label="Nombre"><input className="gd-input" value={p.name || ''} onChange={e => upd(setPacks, i, { name: e.target.value })} /></Campo>
              <Campo label="Créditos" width={130}><input className="gd-input" type="number" min={1} value={p.credits ?? ''} onChange={e => upd(setPacks, i, { credits: e.target.value })} /></Campo>
              <Campo label="Precio en pesos" width={140}><input className="gd-input" type="number" min={0} value={p.price ?? ''} onChange={e => upd(setPacks, i, { price: e.target.value })} /></Campo>
              <Campo label="En dólares (exterior)" width={160}><input className="gd-input" type="number" min={0} step="0.01" value={p.price_usd ?? ''} onChange={e => upd(setPacks, i, { price_usd: e.target.value })} /></Campo>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={p.active !== false} onChange={e => upd(setPacks, i, { active: e.target.checked })} /> Activo</label>
              <button type="button" className="gd-btn gd-btn-icon" onClick={() => setQuitar({ tipo: 'pack', i })} aria-label={`Eliminar paquete ${p.name || i + 1}`}><Trash2 size={16} color="#e11d48" aria-hidden="true" /></button>
            </div>
          ))}
          {packs.length === 0 && <p className="gd-muted">Todavía no hay paquetes.</p>}
          <Aviso m={msgPacks} />
          <div className="gd-fee-actions">
            <button type="button" className="gd-btn" onClick={() => setPacks(p => [...p, { name: '', credits: '', price: '', currency: 'ARS', active: true }])}><Plus size={16} aria-hidden="true" /> Paquete</button>
            <button type="button" className="gd-btn gd-btn-primary gd-push" onClick={savePacks} disabled={busy === 'packs'}>{busy === 'packs' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />} Guardar paquetes</button>
          </div>
        </section>

        {settings && (
          <section className="gd-card" aria-labelledby="pa-valor">
            <div>
              <h2 id="pa-valor" className="gd-heading">Valor del crédito</h2>
              <p className="gd-muted">Cómo se convierte lo que consume la IA en créditos que se descuentan del saldo del restaurante.</p>
            </div>
            <div role="group" aria-label="Forma de cálculo" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {([['cost', 'Según el costo real + margen'], ['tokens', 'Fijo por cantidad de tokens']] as const).map(([v, t]) => (
                <button key={v} type="button" aria-pressed={settings.mode === v} className={`gd-btn${settings.mode === v ? ' gd-btn-primary' : ''}`} onClick={() => setSettings({ ...settings, mode: v })}>{t}</button>
              ))}
            </div>
            {settings.mode === 'cost' ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <Campo label="Margen sobre el costo (%)" width={200}><input className="gd-input" type="number" min={0} value={settings.cost_markup_pct} onChange={e => setSettings({ ...settings, cost_markup_pct: e.target.value })} /></Campo>
                <Campo label="1 crédito equivale a (US$)" width={220}><input className="gd-input" type="number" min={0} step="0.0001" value={settings.credit_usd_value} onChange={e => setSettings({ ...settings, credit_usd_value: e.target.value })} /></Campo>
              </div>
            ) : (
              <Campo label="Tokens por crédito (entrada + caché + salida)" width={320}><input className="gd-input" type="number" min={1} value={settings.tokens_per_credit} onChange={e => setSettings({ ...settings, tokens_per_credit: e.target.value })} /></Campo>
            )}
            <p className="gd-muted">{estimado}</p>

            <h3 style={{ fontWeight: 500, margin: '8px 0 0' }}>Venta de paquetes</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              <Campo label="Los créditos comprados vencen a los (meses)" width={300}><input className="gd-input" type="number" min={1} value={settings.purchased_expiry_months ?? 12} onChange={e => setSettings({ ...settings, purchased_expiry_months: e.target.value })} /></Campo>
              <Campo label="Aviso de saldo bajo (créditos)" width={220}><input className="gd-input" type="number" min={0} value={settings.low_balance_threshold ?? 500} onChange={e => setSettings({ ...settings, low_balance_threshold: e.target.value })} /></Campo>
            </div>
            <p className="gd-muted">Cada empresa paga en la moneda de su país: las de Argentina, en pesos con Mercado Pago; las del exterior, en dólares (por ahora se les cargan los créditos a mano).</p>

            <h3 style={{ fontWeight: 500, margin: '8px 0 0' }}>Precios del proveedor de IA (US$ por millón de tokens)</h3>
            <p className="gd-muted">Sirven para calcular el costo real en modo «según el costo». Cámbialos si el proveedor ajusta sus precios. Los de caché son una estimación.</p>
            <div className="gd-fee-wrap">
              <table className="gd-fee-table">
                <thead><tr><th scope="col">Modelo</th><th scope="col">Entrada</th><th scope="col">Escribir caché</th><th scope="col">Leer caché</th><th scope="col">Salida</th></tr></thead>
                <tbody>
                  {rates.map((r, i) => (
                    <tr key={r.model}>
                      <td>{r.model}</td>
                      {(['input_per_mtok', 'cache_write_per_mtok', 'cache_read_per_mtok', 'output_per_mtok'] as const).map(k => (
                        <td key={k}><input className="gd-input" style={{ width: 96 }} type="number" min={0} step="0.001" aria-label={`${r.model} ${k}`} value={r[k]} onChange={e => upd(setRates, i, { [k]: e.target.value })} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Aviso m={msgSet} />
            <div className="gd-fee-actions">
              <button type="button" className="gd-btn gd-btn-primary gd-push" onClick={saveSettings} disabled={busy === 'set'}>{busy === 'set' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />} Guardar valor del crédito</button>
            </div>
          </section>
        )}
      </div>
    </>
  );
};

export default PlatformAccountPanel;
