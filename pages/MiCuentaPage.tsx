import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, Save, Sparkles, Store, Upload, Plus } from 'lucide-react';
import { supabase } from '../supabase';
import { errorCuit, formatearCuit, soloDigitosCuit } from '../lib/cuit';
import { PROVINCIAS, provinciaId, cargarLocalidades, cargarCodigosPostales, codigosDeLocalidad, type CodigoPostal } from '../lib/argentina';
import SearchSelect from '../components/SearchSelect';
import { precioPlan } from '../lib/planPricing';
import { PAISES, nombrePais, codigoPais, monedaDePais } from '../lib/paises';
import './dashboard.css';

const db: any = supabase;

const REDES = [
  { key: 'instagram', label: 'Instagram', placeholder: '@turestaurante o URL' },
  { key: 'tiktok', label: 'TikTok', placeholder: '@turestaurante o URL' },
  { key: 'facebook', label: 'Facebook', placeholder: 'usuario o URL' },
  { key: 'youtube', label: 'YouTube', placeholder: '@canal o URL' },
  { key: 'website', label: 'Sitio web', placeholder: 'https://…' },
] as const;
type RedKey = typeof REDES[number]['key'];
type Scope = Record<string, 'chain' | 'local'>;
const DOM = [
  { key: 'province', label: 'Provincia', width: 230 },
  { key: 'locality', label: 'Localidad', width: 230 },
  { key: 'postal_code', label: 'Código postal', width: 130 },
  { key: 'street', label: 'Calle', width: 260 },
  { key: 'street_number', label: 'Número', width: 110 },
  { key: 'floor', label: 'Piso', width: 90 },
  { key: 'unit', label: 'Oficina, depto. o local', width: 190 },
] as const;
type DomKey = typeof DOM[number]['key'];

const num = (n: number | string | null | undefined, max = 1) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: max }).format(Number(n || 0));
const money = (n: number, cur = 'ARS') => new Intl.NumberFormat('es-AR', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(Number(n || 0));
const fecha = (d: string) => new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const KIND: Record<string, string> = { purchase: 'Compra de créditos', grant: 'Crédito otorgado', adjust: 'Ajuste', usage: 'Uso', included: 'Créditos incluidos del plan', expire: 'Vencimiento' };
const FEATURE: Record<string, string> = { asistente: 'Asistente de comidas', reporte: 'Reporte con IA' };

const MiCuentaPage: React.FC<{ isSuper: boolean }> = ({ isSuper }) => {
  const { chainId } = useParams<{ chainId: string }>();
  const [loading, setLoading] = useState(true);
  const [chain, setChain] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [cuenta, setCuenta] = useState<any>(null);
  const [paquetes, setPaquetes] = useState<any[]>([]);
  const [mov, setMov] = useState<any[]>([]);
  const [locales, setLocales] = useState(1);
  const [resumen, setResumen] = useState<any>(null);
  const [comprando, setComprando] = useState<string | null>(null);
  const [msgCompra, setMsgCompra] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Datos de la cadena (formulario)
  const [name, setName] = useState('');
  const [legal, setLegal] = useState('');
  const [cuit, setCuit] = useState('');
  const [cuitTocado, setCuitTocado] = useState(false);
  const [pais, setPais] = useState('AR');
  const [paisCuenta, setPaisCuenta] = useState('AR'); // el guardado: define la moneda de cobro
  const [taxId, setTaxId] = useState('');
  const [localidades, setLocalidades] = useState<string[]>([]);
  const [cargandoLoc, setCargandoLoc] = useState(false);
  const [errorLoc, setErrorLoc] = useState(false);
  const [codigos, setCodigos] = useState<CodigoPostal[]>([]);
  const [dom, setDom] = useState<Record<DomKey, string>>({ postal_code: '', province: '', locality: '', street: '', street_number: '', floor: '', unit: '' });
  const [urls, setUrls] = useState<Record<RedKey, string>>({ instagram: '', tiktok: '', facebook: '', youtube: '', website: '' });
  const [scope, setScope] = useState<Scope>({});
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [msgDatos, setMsgDatos] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Plan (super admin)
  const [planSel, setPlanSel] = useState('');
  const [msgPlan, setMsgPlan] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);

  // Crédito (super admin)
  const [otorgar, setOtorgar] = useState('');
  const [nota, setNota] = useState('');
  const [msgCred, setMsgCred] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [savingCred, setSavingCred] = useState(false);

  const moneda = monedaDePais(paisCuenta);
  // Plan con el precio en la moneda de la empresa.
  const planEn = (p: any) => (p ? { ...p, currency: moneda, price_monthly: moneda === 'USD' ? p.price_monthly_usd : p.price_monthly } : p);
  const precioPaquete = (p: any) => (moneda === 'USD' ? p.price_usd : p.price);

  const load = async () => {
    if (!chainId) return;
    // El resumen vence lotes y otorga los créditos incluidos del mes antes de leer saldo y movimientos.
    const r: any = await db.rpc('ai_account_summary', { p_chain: chainId });
    setResumen(r.error ? null : r.data);
    const [c, p, a, k, l, f, b]: any[] = await Promise.all([
      db.from('chains').select('*').eq('id', chainId).single(),
      db.from('plans').select('*').eq('active', true).order('sort_order').order('name'),
      db.from('chain_accounts').select('*').eq('chain_id', chainId).maybeSingle(),
      db.from('ai_credit_packages').select('*').eq('active', true).order('sort_order').order('credits'),
      db.from('ai_credit_ledger').select('*').eq('chain_id', chainId).order('created_at', { ascending: false }).limit(200),
      db.from('chain_fiscal').select('*').eq('chain_id', chainId).maybeSingle(),
      db.from('branches').select('id', { count: 'exact', head: true }).eq('chain_id', chainId),
    ]);
    setLocales(Math.max(1, Number(b.count) || 1));
    if (c.data) {
      setChain(c.data);
      setName(c.data.name || '');
      setLegal(f.data?.legal_name || '');
      setCuit(formatearCuit(f.data?.cuit || ''));
      setPais(f.data?.country || 'AR');
      setPaisCuenta(f.data?.country || 'AR');
      setTaxId(f.data?.tax_id || '');
      setDom(Object.fromEntries(DOM.map(d => [d.key, f.data?.[d.key] || ''])) as Record<DomKey, string>);
      setUrls({ instagram: c.data.instagram_url || '', tiktok: c.data.tiktok_url || '', facebook: c.data.facebook_url || '', youtube: c.data.youtube_url || '', website: c.data.website_url || '' });
      setScope((c.data.social_scope || {}) as Scope);
    }
    setPlans(p.data || []);
    setCuenta(a.data || null);
    setPlanSel(a.data?.plan_id || '');
    setPaquetes(k.data || []);
    setMov(l.data || []);
    setLoading(false);
  };
  useEffect(() => { setLoading(true); load(); /* eslint-disable-next-line */ }, [chainId]);

  // Localidades de la provincia elegida (Georef, datos.gob.ar)
  useEffect(() => {
    const id = pais === 'AR' ? provinciaId(dom.province) : null;
    setErrorLoc(false);
    if (!id) { setLocalidades([]); setCodigos([]); return; }
    let vivo = true;
    cargarCodigosPostales(id).then(c => { if (vivo) setCodigos(c); }).catch(() => { if (vivo) setCodigos([]); });
    setCargandoLoc(true);
    cargarLocalidades(id).then(l => { if (vivo) setLocalidades(l); }).catch(() => { if (vivo) { setLocalidades([]); setErrorLoc(true); } }).finally(() => { if (vivo) setCargandoLoc(false); });
    return () => { vivo = false; };
  }, [dom.province, pais]);

  // Códigos postales: los de la localidad elegida primero; el resto de la provincia al buscar
  const cpSugeridos = useMemo(() => Array.from(new Set(codigosDeLocalidad(codigos, dom.locality).map(c => c.cp))), [codigos, dom.locality]);
  const cpOpciones = useMemo(() => Array.from(new Set(codigos.map(c => c.cp))), [codigos]);
  const cpDetalle = useMemo(() => {
    const m: Record<string, string> = {};
    codigos.forEach(c => { if (!m[c.cp]) m[c.cp] = c.lugar.replace(/\s*\(.*$/, ''); });
    cpSugeridos.forEach(cp => { m[cp] = dom.locality; });
    return m;
  }, [codigos, cpSugeridos, dom.locality]);

  const planActual = useMemo(() => plans.find(p => p.id === cuenta?.plan_id) || null, [plans, cuenta]);
  const saldo = Number(cuenta?.ai_credits || 0);

  const usoMes = useMemo(() => {
    const desde = new Date(); desde.setDate(1); desde.setHours(0, 0, 0, 0);
    const por: Record<string, number> = {};
    mov.filter(m => m.kind === 'usage' && new Date(m.created_at) >= desde).forEach(m => { por[m.feature || 'otro'] = (por[m.feature || 'otro'] || 0) + Math.abs(Number(m.delta)); });
    return por;
  }, [mov]);

  const elegirLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setLogoFile(f);
    setLogoPreview(URL.createObjectURL(f));
  };

  const guardarDatos = async () => {
    if (!chain) return;
    if (!name.trim()) { setMsgDatos({ type: 'error', text: 'El nombre no puede quedar vacío.' }); return; }
    const eCuit = pais === 'AR' ? errorCuit(cuit) : null;
    if (eCuit) { setCuitTocado(true); setMsgDatos({ type: 'error', text: eCuit }); return; }
    setSaving(true); setMsgDatos(null);
    const cambios: Record<string, any> = {
      name: name.trim(),
      social_scope: Object.fromEntries(Object.entries(scope).filter(([, v]) => v === 'chain')),
    };
    REDES.forEach(r => { cambios[`${r.key}_url`] = urls[r.key].trim() || null; });
    if (logoFile) {
      const nombre = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${logoFile.name.split('.').pop()}`;
      const { error: upErr } = await supabase.storage.from('logos').upload(nombre, logoFile);
      if (upErr) { setSaving(false); setMsgDatos({ type: 'error', text: upErr.message || 'No se pudo subir la imagen.' }); return; }
      cambios.logo_url = supabase.storage.from('logos').getPublicUrl(nombre).data.publicUrl;
    }
    const r1 = await db.from('chains').update(cambios).eq('id', chain.id);
    const r2 = r1.error ? r1 : await db.from('chain_fiscal').upsert({ chain_id: chain.id, legal_name: legal.trim() || null, ...(isSuper ? { country: pais } : {}), cuit: pais === 'AR' ? soloDigitosCuit(cuit) || null : null, tax_id: pais === 'AR' ? null : taxId.trim() || null, ...Object.fromEntries(DOM.map(d => [d.key, dom[d.key].trim() || null])), updated_at: new Date().toISOString() }, { onConflict: 'chain_id' });
    const error = r2.error;
    setSaving(false);
    if (error) { setMsgDatos({ type: 'error', text: error.message || 'No se pudieron guardar los cambios.' }); return; }
    setLogoFile(null); setLogoPreview(null);
    setMsgDatos({ type: 'success', text: 'Datos guardados.' });
    load();
  };

  const guardarPlan = async () => {
    if (!chainId) return;
    setSavingPlan(true); setMsgPlan(null);
    const cambio = (planSel || null) !== (cuenta?.plan_id || null);
    const fila: any = { chain_id: chainId, plan_id: planSel || null, updated_at: new Date().toISOString() };
    if (cambio) fila.plan_since = planSel ? new Date().toISOString().slice(0, 10) : null;
    const { error } = await db.from('chain_accounts').upsert(fila, { onConflict: 'chain_id' });
    setSavingPlan(false);
    if (error) { setMsgPlan({ type: 'error', text: error.message || 'No se pudo guardar el plan.' }); return; }
    setMsgPlan({ type: 'success', text: 'Plan actualizado.' });
    load();
  };

  const otorgarCreditos = async () => {
    const n = Number(otorgar.replace(',', '.'));
    if (!chainId || !Number.isFinite(n) || n === 0) { setMsgCred({ type: 'error', text: 'Ingresa una cantidad de créditos distinta de cero.' }); return; }
    setSavingCred(true); setMsgCred(null);
    const { error } = await db.rpc('ai_grant', { p_chain: chainId, p_credits: n, p_kind: n > 0 ? 'grant' : 'adjust', p_note: nota });
    setSavingCred(false);
    if (error) { setMsgCred({ type: 'error', text: error.message || 'No se pudo registrar.' }); return; }
    setOtorgar(''); setNota('');
    setMsgCred({ type: 'success', text: n > 0 ? 'Créditos agregados.' : 'Ajuste registrado.' });
    load();
  };

  // Vuelta desde Mercado Pago (?compra=ok|pendiente|error)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const estado = q.get('compra');
    if (!estado) return;
    setMsgCompra(estado === 'ok'
      ? { type: 'success', text: 'Pago aprobado. Los créditos se acreditan en unos segundos; si no los ves, actualiza la página.' }
      : estado === 'pendiente'
        ? { type: 'success', text: 'El pago quedó pendiente. Los créditos se acreditan cuando Mercado Pago lo apruebe.' }
        : { type: 'error', text: 'El pago no se completó. No se cobró nada; puedes intentarlo de nuevo.' });
    q.delete('compra'); q.delete('collection_id'); q.delete('collection_status'); q.delete('payment_id'); q.delete('status');
    q.delete('external_reference'); q.delete('payment_type'); q.delete('merchant_order_id'); q.delete('preference_id');
    q.delete('site_id'); q.delete('processing_mode'); q.delete('merchant_account_id');
    window.history.replaceState(null, '', window.location.pathname + (q.toString() ? `?${q}` : '') + window.location.hash);
    if (estado === 'ok') { const t = setTimeout(load, 4000); return () => clearTimeout(t); }
    // eslint-disable-next-line
  }, []);

  const comprar = async (paquete: any) => {
    if (!chainId) return;
    setComprando(paquete.id); setMsgCompra(null);
    const { data, error } = await supabase.functions.invoke('ai-credits-checkout', {
      body: { chainId, packageId: paquete.id, returnOrigin: window.location.origin, returnPath: window.location.pathname + window.location.hash },
    });
    if (error || !data?.url) {
      let texto = 'No se pudo iniciar la compra.';
      try { const b = await (error as any)?.context?.json?.(); if (b?.mensaje) texto = b.mensaje; } catch { /* sin detalle */ }
      setComprando(null);
      setMsgCompra({ type: 'error', text: data?.mensaje || texto });
      return;
    }
    window.location.href = data.url;
  };

  if (loading) return <div className="flex flex-col items-center justify-center py-32 gap-4"><Loader2 className="animate-spin text-indigo-600" size={48} /></div>;
  if (!chain) return <p className="text-center py-32 text-gray-400 font-bold">No se encontró el restaurante.</p>;

  const Msg = ({ m }: { m: { type: 'success' | 'error'; text: string } | null }) => m ? (
    <div className="gd-msg" data-kind={m.type} role={m.type === 'error' ? 'alert' : 'status'}>
      {m.type === 'success' ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertCircle size={20} aria-hidden="true" />}
      <p>{m.text}</p>
    </div>
  ) : null;

  const logo = logoPreview || chain.logo_url;
  const campo = (label: string, value: string, onChange: (v: string) => void, placeholder = '', id?: string) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span className="gd-muted">{label}</span>
      <input id={id} className="gd-input" value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
    </label>
  );

  return (
    <div className="gdash">
      <div>
        <h1 className="gd-heading">Mi cuenta</h1>
        <p className="gd-muted">Datos de {chain.name}, plan contratado y crédito de IA.</p>
      </div>

      {/* 1. Datos del restaurante */}
      <section className="gd-card" aria-labelledby="mc-datos">
        <div>
          <h2 id="mc-datos" className="gd-heading">Datos del restaurante</h2>
          <p className="gd-muted">Valen para toda la cadena. Los datos fiscales no se muestran a los comensales.</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ width: 72, height: 72, borderRadius: 16, overflow: 'hidden', border: '1px solid var(--gd-border)', background: 'var(--gd-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {logo ? <img src={logo} alt="Logo del restaurante" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Store size={28} aria-hidden="true" />}
          </div>
          <div>
            <button type="button" className="gd-btn" onClick={() => logoInput.current?.click()}><Upload size={16} aria-hidden="true" /> {logo ? 'Cambiar imagen' : 'Subir imagen'}</button>
            <input ref={logoInput} type="file" accept="image/*" className="hidden" style={{ display: 'none' }} onChange={elegirLogo} aria-label="Imagen del restaurante" />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
          {campo('Nombre del restaurante', name, setName, '', 'mc-nombre')}
          {campo('Razón social', legal, setLegal, 'Nombre legal de la empresa')}
          {isSuper ? (
            <SearchSelect label="País de la empresa" value={nombrePais(pais)} options={PAISES.map(p => p.nombre)} placeholder="Busca el país"
              onChange={v => { const c = codigoPais(v); if (!c || c === pais) return; setPais(c); setDom(x => ({ ...x, province: '', locality: '', postal_code: '' })); }} />
          ) : (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="gd-muted">País de la empresa</span>
              <input className="gd-input" value={nombrePais(pais)} readOnly aria-describedby="mc-pais-msg" />
              <span id="mc-pais-msg" className="gd-muted">Define la moneda en la que pagas. Para cambiarlo, escríbele al equipo de Gustati.</span>
            </label>
          )}
          {pais === 'AR' ? (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="gd-muted">CUIT</span>
            <input className="gd-input" inputMode="numeric" autoComplete="off" placeholder="30-12345678-9" maxLength={13} value={cuit}
              aria-invalid={cuitTocado && !!errorCuit(cuit)} aria-describedby="mc-cuit-msg"
              onChange={e => setCuit(formatearCuit(e.target.value))} onBlur={() => setCuitTocado(true)} />
            <span id="mc-cuit-msg" className="gd-muted" style={{ color: cuitTocado && errorCuit(cuit) ? '#e11d48' : undefined }}>
              {cuitTocado && errorCuit(cuit) ? errorCuit(cuit) : 'Solo números; los guiones se agregan solos.'}
            </span>
          </label>
          ) : campo('Identificación fiscal', taxId, setTaxId, 'Número de registro de la empresa')}
        </div>

        <div>
          <h3 style={{ fontWeight: 500, margin: '8px 0 4px' }}>Domicilio fiscal</h3>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {DOM.map(d => {
            const caja = { flex: `1 1 ${d.width}px`, minWidth: Math.min(d.width, 160) } as React.CSSProperties;
            if (pais !== 'AR' && (d.key === 'province' || d.key === 'locality' || d.key === 'postal_code')) return (
              <label key={d.key} style={{ display: 'flex', flexDirection: 'column', gap: 6, ...caja }}>
                <span className="gd-muted">{d.key === 'province' ? 'Provincia, estado o región' : d.key === 'locality' ? 'Ciudad' : 'Código postal'}</span>
                <input className="gd-input" value={dom[d.key]} onChange={e => setDom(v => ({ ...v, [d.key]: e.target.value }))} />
              </label>
            );
            if (d.key === 'province') return (
              <SearchSelect key={d.key} label={d.label} style={caja} value={dom.province} options={PROVINCIAS.map(p => p.nombre)} placeholder="Elige la provincia"
                onChange={v => setDom(x => ({ ...x, province: v, locality: v === x.province ? x.locality : '', postal_code: v === x.province ? x.postal_code : '' }))} />
            );
            if (d.key === 'locality') return (
              <SearchSelect key={d.key} label={d.label} style={caja} value={dom.locality} options={localidades} loading={cargandoLoc}
                disabled={!dom.province} allowCustom={errorLoc || localidades.length > 0}
                placeholder={!dom.province ? 'Elige primero la provincia' : errorLoc ? 'Escribe la localidad' : 'Busca la localidad'}
                onChange={v => setDom(x => ({ ...x, locality: v, postal_code: v === x.locality ? x.postal_code : '' }))} />
            );
            if (d.key === 'postal_code') return (
              <SearchSelect key={d.key} label={d.label} style={caja} value={dom.postal_code} options={cpOpciones} detalle={cpDetalle} sugeridas={cpSugeridos}
                allowCustom menuMinWidth={280} disabled={!dom.province} placeholder={!dom.province ? 'Elige la provincia' : 'Busca o escribe'}
                onChange={v => setDom(x => ({ ...x, postal_code: v.replace(/\D/g, '').slice(0, 8) }))} />
            );
            return (
              <label key={d.key} style={{ display: 'flex', flexDirection: 'column', gap: 6, ...caja }}>
                <span className="gd-muted">{d.label}</span>
                <input className="gd-input" value={dom[d.key]} inputMode={d.key === 'street_number' ? 'numeric' : undefined} onChange={e => setDom(v => ({ ...v, [d.key]: e.target.value }))} />
              </label>
            );
          })}
        </div>
        {pais === 'AR' && <p className="gd-muted" style={{ fontSize: 12, margin: '8px 0 0' }}>Las sugerencias de código postal vienen de GeoNames (CC BY 4.0) y pueden no estar completas: revísalas. Localidades: Georef, datos.gob.ar.</p>}
        <p className="gd-muted" style={{ margin: '4px 0 0' }}>{pais === 'AR' ? 'Empresa de Argentina: el plan y los créditos de IA se cobran en pesos.' : 'Empresa fuera de Argentina: el plan y los créditos de IA se cobran en dólares.'}</p>

        <div>
          <h3 style={{ fontWeight: 500, margin: '8px 0 4px' }}>Redes sociales y sitio web</h3>
          <p className="gd-muted">Para cada una elige si es la misma en todos los locales o si cada local tiene la suya. Las generales reemplazan a las de los locales cuando el comensal las ve.</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {REDES.map(r => {
            const general = scope[r.key] === 'chain';
            return (
              <div key={r.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 120px) auto 1fr', gap: 12, alignItems: 'center' }}>
                <span style={{ fontWeight: 500 }}>{r.label}</span>
                <div role="group" aria-label={`Alcance de ${r.label}`} style={{ display: 'inline-flex', border: '1px solid var(--gd-line)', borderRadius: 8, overflow: 'hidden' }}>
                  {([['chain', 'General'], ['local', 'Por local']] as const).map(([v, t]) => {
                    const activo = (v === 'chain') === general;
                    return (
                      <button key={v} type="button" aria-pressed={activo} onClick={() => setScope(s => ({ ...s, [r.key]: v }))}
                        style={{ padding: '10px 14px', minHeight: 44, border: 0, cursor: 'pointer', font: 'inherit', background: activo ? 'var(--gd-accent-strong)' : 'transparent', color: activo ? '#fff' : 'var(--gd-text)' }}>{t}</button>
                    );
                  })}
                </div>
                {general ? (
                  <input className="gd-input" aria-label={`${r.label} de la cadena`} value={urls[r.key]} placeholder={r.placeholder} onChange={e => setUrls(u => ({ ...u, [r.key]: e.target.value }))} />
                ) : (
                  <span className="gd-muted">Cada local la define en su ficha (<Link to={`/super-admin/chain/${chain.id}/locals`} style={{ textDecoration: 'underline' }}>Locales</Link>).</span>
                )}
              </div>
            );
          })}
        </div>

        <Msg m={msgDatos} />
        <div className="gd-fee-actions">
          <button type="button" className="gd-btn gd-btn-primary gd-push" onClick={guardarDatos} disabled={saving}>
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />} Guardar datos
          </button>
        </div>
      </section>

      {/* 2. Plan contratado */}
      <section className="gd-card" aria-labelledby="mc-plan">
        <div>
          <h2 id="mc-plan" className="gd-heading">Plan de Gustati</h2>
          <p className="gd-muted">El plan que tiene contratado el restaurante.</p>
        </div>
        {planActual ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p className="gd-display">{planActual.name}</p>
            {planActual.description && <p className="gd-muted">{planActual.description}</p>}
            {(() => {
              const pr = precioPlan(planEn(planActual), locales);
              const nota = planActual.price_note ? ` ${planActual.price_note}` : '';
              const porLocal = planActual.per_location !== false;
              return (
                <>
                  <p>
                    {pr.aConvenir || pr.mensual == null ? <strong>Precio a convenir</strong> : <strong>{money(pr.mensual, moneda)}{nota} / mes</strong>}
                    {cuenta?.plan_since && <span className="gd-muted"> · desde {new Date(cuenta.plan_since + 'T00:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}</span>}
                  </p>
                  {!pr.aConvenir && pr.porLocal != null && porLocal && (
                    <p className="gd-muted">
                      {pr.locales} {pr.locales === 1 ? 'local' : 'locales'} × {money(pr.porLocal, moneda)}
                      {pr.descuentoPct > 0 ? ` (${num(pr.descuentoPct)}% de descuento por cantidad de locales)` : ''}
                      {pr.locales > locales ? ` · el plan se cobra desde ${pr.locales} locales` : ''}
                    </p>
                  )}
                  {pr.anual != null && <p className="gd-muted">Pagando el año por adelantado: {money(pr.anual, moneda)}{nota} ({num(planActual.annual_discount_pct)}% de descuento).</p>}
                  {pr.creditosMes > 0 && <p className="gd-muted">Incluye {num(pr.creditosMes, 0)} créditos de IA por mes{porLocal && locales > 1 ? ` (${num(planActual.included_credits, 0)} por local)` : ''}.</p>}
                </>
              );
            })()}
            {(planActual.features || []).length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 20, listStyle: "disc" }}>{planActual.features.map((f: string) => <li key={f}>{f}</li>)}</ul>
            )}
          </div>
        ) : (
          <p className="gd-muted">Todavía no tiene un plan asignado. Escribe al equipo de Gustati para contratar uno.</p>
        )}
        {isSuper && (
          <>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 360 }}>
              <span className="gd-muted">Asignar plan (solo Gustati)</span>
              <select className="gd-input" value={planSel} onChange={e => setPlanSel(e.target.value)}>
                <option value="">Sin plan</option>
                {plans.map(p => {
                  const pr = precioPlan(planEn(p), locales);
                  return <option key={p.id} value={p.id}>{p.name} · {pr.mensual == null ? 'a convenir' : `${money(pr.mensual, moneda)} / mes`}</option>;
                })}
              </select>
            </label>
            <Msg m={msgPlan} />
            <div className="gd-fee-actions">
              <button type="button" className="gd-btn gd-btn-primary gd-push" onClick={guardarPlan} disabled={savingPlan || (planSel || '') === (cuenta?.plan_id || '')}>
                {savingPlan ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />} Guardar plan
              </button>
            </div>
          </>
        )}
      </section>

      {/* 3. Crédito de IA */}
      <section className="gd-card" aria-labelledby="mc-ia">
        <div>
          <h2 id="mc-ia" className="gd-heading">Crédito de IA</h2>
          <p className="gd-muted">Se usa en el asistente de comidas de los comensales y en los reportes con IA.</p>
        </div>

        <dl className="gd-strip">
          <div><dt>Saldo disponible</dt><dd className="gd-display">{num(saldo)}</dd><dd className="gd-hint">créditos</dd></div>
          {Number(resumen?.included_month) > 0 && (
            <div><dt>Incluidos del mes</dt><dd className="gd-display">{num(resumen.included_remaining, 0)}</dd><dd className="gd-hint">de {num(resumen.included_month, 0)} · vencen a fin de mes</dd></div>
          )}
          {Number(resumen?.other_remaining) > 0 && (
            <div><dt>Comprados u otorgados</dt><dd className="gd-display">{num(resumen.other_remaining, 0)}</dd><dd className="gd-hint">{resumen.next_expiry ? `${num(resumen.next_expiry_credits, 0)} vencen el ${new Date(resumen.next_expiry).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'sin vencimiento'}</dd></div>
          )}
          {(Object.entries(usoMes) as [string, number][]).map(([f, v]) => (
            <div key={f}><dt>{FEATURE[f] || f} (este mes)</dt><dd className="gd-display">{num(v as number)}</dd><dd className="gd-hint">créditos usados</dd></div>
          ))}
          {Object.keys(usoMes).length === 0 && <div><dt>Uso este mes</dt><dd className="gd-display">0</dd><dd className="gd-hint">créditos usados</dd></div>}
        </dl>

        {saldo <= 0 ? (
          <div className="gd-msg" data-kind="error" role="alert">
            <AlertCircle size={20} aria-hidden="true" />
            <p>Sin crédito: el asistente de comidas y los reportes con IA están desactivados hasta que se recargue el saldo.</p>
          </div>
        ) : saldo < Number(resumen?.low_balance_threshold ?? 500) ? (
          <div className="gd-msg" data-kind="error" role="status">
            <AlertCircle size={20} aria-hidden="true" />
            <p>Saldo bajo: quedan {num(saldo, 0)} créditos. Cuando se terminen, el asistente de comidas deja de mostrarse a los comensales. Recarga con un paquete.</p>
          </div>
        ) : Number(resumen?.included_used_pct) >= 75 ? (
          <div className="gd-msg" data-kind="error" role="status">
            <AlertCircle size={20} aria-hidden="true" />
            <p>Ya usaste el {num(resumen.included_used_pct, 0)}% de los créditos incluidos de este mes. {Number(resumen?.other_remaining) > 0 ? 'Después se usan los comprados.' : 'Cuando se terminen, recarga con un paquete para que el asistente siga activo.'}</p>
          </div>
        ) : null}

        <div>
          <h3 style={{ fontWeight: 500, margin: '0 0 8px' }}>Paquetes de créditos</h3>
          {paquetes.length === 0 ? <p className="gd-muted">Todavía no hay paquetes disponibles.</p> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              {paquetes.map(p => (
                <div key={p.id} style={{ border: '1px solid var(--gd-line)', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <p style={{ fontWeight: 500 }}>{p.name}</p>
                  <p className="gd-display" style={{ fontSize: 24 }}>{num(p.credits, 0)} <span className="gd-muted" style={{ fontSize: 14 }}>créditos</span></p>
                  <p>
                    {precioPaquete(p) == null ? <span className="gd-muted">Sin precio en {moneda === 'USD' ? 'dólares' : 'pesos'}</span> : <>{money(precioPaquete(p), moneda)}{moneda === 'ARS' ? ' + IVA' : ''}</>}
                  </p>
                  {moneda === 'ARS' && (
                    <button type="button" className="gd-btn gd-btn-primary" onClick={() => comprar(p)} disabled={!!comprando || !(Number(p.price) > 0)}>
                      {comprando === p.id ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null} Comprar
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          <p className="gd-muted" style={{ marginTop: 8 }}>
            {moneda === 'ARS' ? 'El pago se hace con Mercado Pago, en pesos.' : 'Para empresas fuera de Argentina, el pago en dólares todavía no está disponible online: escríbele al equipo de Gustati y te cargamos los créditos.'} Los créditos comprados vencen a los {num(resumen?.purchased_expiry_months ?? 12, 0)} meses; los incluidos del plan, a fin de cada mes. Siempre se usan primero los incluidos.
          </p>
          <Msg m={msgCompra} />
        </div>

        {isSuper && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 160 }}>
              <span className="gd-muted">Créditos (usa − para ajustar)</span>
              <input className="gd-input" inputMode="decimal" value={otorgar} onChange={e => setOtorgar(e.target.value)} placeholder="1000" />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 200 }}>
              <span className="gd-muted">Nota (opcional)</span>
              <input className="gd-input" value={nota} onChange={e => setNota(e.target.value)} placeholder="Compra por transferencia, bonificación…" />
            </label>
            <button type="button" className="gd-btn gd-btn-primary" onClick={otorgarCreditos} disabled={savingCred}>
              {savingCred ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />} Registrar créditos
            </button>
          </div>
        )}
        <Msg m={msgCred} />

        <div>
          <h3 style={{ fontWeight: 500, margin: '0 0 8px' }}>Últimos movimientos</h3>
          {mov.length === 0 ? <p className="gd-muted">Todavía no hay movimientos.</p> : (
            <div className="gd-fee-wrap">
              <table className="gd-fee-table">
                <thead><tr><th scope="col">Fecha</th><th scope="col">Detalle</th><th scope="col" style={{ textAlign: 'right' }}>Créditos</th></tr></thead>
                <tbody>
                  {mov.slice(0, 20).map(m => (
                    <tr key={m.id}>
                      <td className="gd-muted">{fecha(m.created_at)}</td>
                      <td>{m.kind === 'usage' ? (FEATURE[m.feature] || 'Uso de IA') : KIND[m.kind]}{m.note ? <span className="gd-muted"> · {m.note}</span> : null}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{Number(m.delta) > 0 ? '+' : ''}{num(m.delta, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="gd-muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} aria-hidden="true" /> Cada respuesta del asistente o reporte descuenta créditos según lo que consume.</p>
      </section>
    </div>
  );
};

export default MiCuentaPage;
