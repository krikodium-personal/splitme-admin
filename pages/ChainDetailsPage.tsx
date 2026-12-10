import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MoreVertical, Copy, Edit3, ArrowLeft, Store, Plus, MapPin, Key, ExternalLink, Loader2, CheckCircle2, AlertTriangle, Save, X, Trash2, Users, TrendingUp, ShoppingBag } from 'lucide-react';
import { supabase } from '../supabase';
import PlatformFeePanel from '../components/PlatformFeePanel';
import { Chain, MenuMode, MENU_MODES, Restaurant } from '../types';
import NewRestaurantModal from '../components/NewRestaurantModal';
import DuplicateLocalModal from '../components/DuplicateLocalModal';

// Restaurante (cadena): sus datos, el modo de menú y la lista de locales.
const PERIODS = [
  { key: '7', label: '7 días', days: 7 },
  { key: '30', label: '30 días', days: 30 },
  { key: '365', label: 'Año', days: 365 },
];
const money = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;

// Solo el super admin cambia el modo de menú, crea o borra locales y administra a los administradores del restaurante.
const ChainDetailsPage: React.FC<{ isSuper?: boolean; canEditLocals?: boolean; canManageUsers?: boolean; view?: 'resumen' | 'locales' }> = ({ isSuper = true, canEditLocals = isSuper, canManageUsers = isSuper, view = 'resumen' }) => {
  const verResumen = view === 'resumen';
  const verLocales = view === 'locales';
  const { chainId } = useParams<{ chainId: string }>();
  const navigate = useNavigate();

  const [chain, setChain] = useState<Chain | null>(null);
  const [locales, setLocales] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewLocal, setShowNewLocal] = useState(false);
  const [name, setName] = useState('');
  const [menuMode, setMenuMode] = useState<MenuMode>('per_local');
  const [saving, setSaving] = useState(false);
  const [confirmMode, setConfirmMode] = useState(false);
  const [period, setPeriod] = useState('30');
  const [summary, setSummary] = useState<Record<string, { closed: number; sales: number; open: number }>>({});
  const [toDelete, setToDelete] = useState<{ kind: 'local' | 'chain'; id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [toDuplicate, setToDuplicate] = useState<Restaurant | null>(null);
  const [toEdit, setToEdit] = useState<Restaurant | null>(null);
  const [menuLocal, setMenuLocal] = useState<string | null>(null);
  useEffect(() => {
    if (!menuLocal) return;
    const cerrar = () => setMenuLocal(null);
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(); };
    document.addEventListener('click', cerrar);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('click', cerrar); document.removeEventListener('keydown', tecla); };
  }, [menuLocal]);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => { if (chainId) load(); }, [chainId]);
  useEffect(() => {
    if (!chainId) return;
    const days = PERIODS.find(p => p.key === period)!.days;
    const from = new Date(Date.now() - days * 86400000).toISOString();
    (supabase as any).rpc('chain_sales_summary', { p_chain: chainId, p_from: from }).then(({ data }: any) => {
      const m: Record<string, { closed: number; sales: number; open: number }> = {};
      (data || []).forEach((r: any) => { m[r.branch_id] = { closed: Number(r.closed_orders), sales: Number(r.sales), open: Number(r.open_orders) }; });
      setSummary(m);
    });
  }, [chainId, period]);
  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true); setDeleteError(null);
    const db = supabase as any;
    if (toDelete.kind === 'local') {
      const [a, b] = await Promise.all([
        db.from('orders').select('id', { count: 'exact', head: true }).eq('branch_id', toDelete.id),
        db.from('orders_archive').select('id', { count: 'exact', head: true }).eq('branch_id', toDelete.id),
      ]);
      if ((a.count || 0) + (b.count || 0) > 0) {
        setDeleting(false);
        setDeleteError('Este local tiene pedidos registrados y no se puede borrar sin perder su historial de ventas.');
        return;
      }
    }
    const { data: removed, error } = await db.from(toDelete.kind === 'local' ? 'branches' : 'chains').delete().eq('id', toDelete.id).select('id');
    setDeleting(false);
    if (error) {
      setDeleteError((error.code === '23503' || /foreign key/i.test(error.message || '')) ? 'Tiene usuarios u otros datos asociados que hay que quitar antes de borrarlo.' : (error.message || 'No se pudo borrar.'));
      return;
    }
    if (!removed || removed.length === 0) { setDeleteError('No se pudo borrar: no tienes permiso para hacerlo.'); return; }
    if (toDelete.kind === 'chain') { navigate('/super-admin'); return; }
    setToDelete(null);
    load();
  };

  const load = async () => {
    // El cliente tipado de Supabase aún no conoce la tabla chains
    const [c, l]: any[] = await Promise.all([
      supabase.from('chains').select('id, name, logo_url, menu_mode').eq('id', chainId).single(),
      supabase.from('branches').select('*').eq('chain_id', chainId).order('name'),
    ]);
    if (c.data) {
      setChain(c.data as Chain);
      setName(c.data.name);
      setMenuMode(c.data.menu_mode as MenuMode);
    }
    setLocales((l.data as Restaurant[]) || []);
    setLoading(false);
  };

  const modeChanged = !!chain && menuMode !== chain.menu_mode;
  const logoInput = useRef<HTMLInputElement>(null);
  const [editando, setEditando] = useState(false);
  const [guardandoDatos, setGuardandoDatos] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [errorDatos, setErrorDatos] = useState<string | null>(null);
  const abrirEdicion = () => { if (!chain) return; setName(chain.name); setLogoFile(null); setLogoPreview(null); setErrorDatos(null); setEditando(true); };
  const cerrarEdicion = () => { if (chain) setName(chain.name); setLogoFile(null); setLogoPreview(null); setEditando(false); };
  const elegirLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setLogoFile(f);
    setLogoPreview(URL.createObjectURL(f));
  };
  const guardarDatos = async () => {
    if (!chain) return;
    const nuevo = name.trim();
    if (!nuevo) { setErrorDatos('El nombre no puede quedar vacío.'); return; }
    setGuardandoDatos(true);
    setErrorDatos(null);
    const cambios: { name?: string; logo_url?: string } = {};
    if (nuevo !== chain.name) cambios.name = nuevo;
    if (logoFile) {
      const nombre = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${logoFile.name.split('.').pop()}`;
      const { error: upErr } = await supabase.storage.from('logos').upload(nombre, logoFile);
      if (upErr) { setGuardandoDatos(false); setErrorDatos(upErr.message || 'No se pudo subir la imagen.'); return; }
      cambios.logo_url = supabase.storage.from('logos').getPublicUrl(nombre).data.publicUrl;
    }
    if (Object.keys(cambios).length > 0) {
      const { error } = await supabase.from('chains').update(cambios).eq('id', chain.id);
      if (error) { setGuardandoDatos(false); setErrorDatos(error.message || 'No se pudieron guardar los cambios.'); return; }
    }
    setGuardandoDatos(false);
    setEditando(false);
    setLogoFile(null);
    setLogoPreview(null);
    if (Object.keys(cambios).length > 0) { setMessage({ type: 'success', text: 'Datos del restaurante actualizados.' }); load(); }
  };

  const save = async () => {
    if (!chain) return;
    setSaving(true);
    setMessage(null);
    const { error } = await supabase.from('chains').update({ menu_mode: menuMode }).eq('id', chain.id);
    setSaving(false);
    setConfirmMode(false);
    if (error) {
      setMessage({ type: 'error', text: error.message || 'No se pudieron guardar los cambios.' });
    } else {
      setMessage({ type: 'success', text: 'Cambios guardados.' });
      load();
    }
  };

  const onSaveClick = () => (modeChanged ? setConfirmMode(true) : save());

  if (loading) return (
    <div className="flex flex-col items-center justify-center py-32 gap-4">
      <Loader2 className="animate-spin text-indigo-600" size={48} />
    </div>
  );
  if (!chain) return <p className="text-center py-32 text-gray-400 font-bold">No se encontró el restaurante.</p>;

  return (
    <div className="max-w-6xl mx-auto space-y-10 animate-in fade-in duration-500 pb-24">
      {toDuplicate && chain && (
        <DuplicateLocalModal
          local={toDuplicate}
          menuMode={chain.menu_mode}
          onClose={() => setToDuplicate(null)}
          onDone={nuevo => {
            setToDuplicate(null);
            setMessage({ type: 'success', text: `Local «${nuevo.name}» creado${nuevo.access_code ? ` (código ${nuevo.access_code})` : ''}. Agrega sus usuarios desde «Administrar usuarios».` });
            window.scrollTo({ top: 0 }); document.getElementById('admin-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
            load();
          }}
        />
      )}
      <NewRestaurantModal isOpen={showNewLocal} chainId={chain.id} onClose={() => setShowNewLocal(false)} onSuccess={load} />
      {toEdit && (
        <NewRestaurantModal isOpen chainId={chain.id} initialData={toEdit} onClose={() => setToEdit(null)} onSuccess={() => { setMessage({ type: 'success', text: `Datos de «${toEdit.name}» actualizados.` }); load(); }} />
      )}

      {confirmMode && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white rounded-[2rem] p-8 shadow-2xl border border-gray-100">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center shrink-0"><AlertTriangle size={24} /></div>
              <div>
                <h3 className="text-xl font-black text-gray-900">¿Cambiar el modo de menú?</h3>
                <p className="text-sm text-gray-600 mt-2">
                  Pasarás de «{MENU_MODES.find(m => m.value === chain.menu_mode)?.title}» a «{MENU_MODES.find(m => m.value === menuMode)?.title}».
                </p>
                <p className="text-sm text-gray-600 mt-2">
                  Los platos que ya están cargados <strong>no se mueven ni se combinan solos</strong>. Revisa el menú de cada local después del cambio.
                </p>
              </div>
            </div>
            <div className="flex gap-3 mt-8">
              <button onClick={() => setConfirmMode(false)} className="flex-1 py-3 rounded-2xl font-bold text-gray-500 bg-gray-100 hover:bg-gray-200">Cancelar</button>
              <button onClick={save} disabled={saving} className="flex-[2] py-3 rounded-2xl font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2">
                {saving ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />} Cambiar modo
              </button>
            </div>
          </div>
        </div>
      )}

      {toDelete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white rounded-[2rem] p-8 shadow-2xl border border-gray-100">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center shrink-0"><Trash2 size={24} /></div>
              <div>
                <h3 className="text-xl font-black text-gray-900">{toDelete.kind === 'local' ? '¿Borrar este local?' : '¿Borrar este restaurante?'}</h3>
                <p className="text-sm text-gray-600 mt-2">Vas a borrar <strong>{toDelete.name}</strong>. {toDelete.kind === 'local' ? 'Se eliminan también sus mesas, meseros y menú propio.' : 'Solo se puede borrar si no tiene locales.'} Esta acción no se puede deshacer.</p>
                {deleteError && <p className="text-sm text-rose-600 font-bold mt-3">{deleteError}</p>}
              </div>
            </div>
            <div className="flex gap-3 mt-8">
              <button onClick={() => { setToDelete(null); setDeleteError(null); }} className="flex-1 py-3 rounded-2xl font-bold text-gray-500 bg-gray-100 hover:bg-gray-200">Cancelar</button>
              <button onClick={confirmDelete} disabled={deleting} className="flex-[2] py-3 rounded-2xl font-black text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-2">
                {deleting ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />} Sí, borrar
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-6">
        {isSuper && <button onClick={() => navigate('/super-admin')} className="p-4 bg-white border border-gray-100 rounded-2xl text-gray-400 hover:text-indigo-600 hover:shadow-lg transition-all">
          <ArrowLeft size={20} />
        </button>}
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-16 h-16 bg-gray-50 rounded-2xl overflow-hidden border border-gray-100 flex items-center justify-center shrink-0">
            {chain.logo_url ? (
              <img src={chain.logo_url} alt={chain.name} className="w-full h-full object-cover" />
            ) : (
              <div className="flex items-center justify-center w-full h-full bg-indigo-50 text-indigo-600 font-black text-xl">{chain.name.substring(0, 2).toUpperCase()}</div>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Restaurante</p>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-4xl font-black text-gray-900 tracking-tighter truncate">{chain.name}</h1>
              {isSuper && (
                <button onClick={abrirEdicion} className="p-2 rounded-xl text-gray-400 hover:text-indigo-600 hover:bg-gray-100 shrink-0" title="Editar nombre e imagen" aria-label="Editar nombre e imagen del restaurante">
                  <Edit3 size={18} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {editando && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40" onClick={cerrarEdicion}>
          <div role="dialog" aria-modal="true" aria-label="Editar restaurante" className="w-full max-w-md bg-white rounded-[2rem] p-8 shadow-2xl border border-gray-100" onClick={e => e.stopPropagation()}>
            <h3 className="text-xl font-black text-gray-900">Editar restaurante</h3>
            <div className="mt-6 flex items-center gap-4">
              <button type="button" onClick={() => logoInput.current?.click()} className="relative w-20 h-20 rounded-2xl overflow-hidden border border-gray-100 bg-gray-50 flex items-center justify-center shrink-0 group" aria-label="Cambiar imagen">
                {(logoPreview || chain.logo_url) ? (
                  <img src={logoPreview || chain.logo_url!} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span className="font-black text-xl text-indigo-600">{chain.name.substring(0, 2).toUpperCase()}</span>
                )}
                <span className="absolute inset-0 bg-black/40 text-white text-[11px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">Cambiar</span>
              </button>
              <input ref={logoInput} type="file" accept="image/*" className="hidden" onChange={elegirLogo} />
              <p className="text-sm text-gray-500">Toca la imagen para cambiarla.</p>
            </div>
            <div className="mt-6 space-y-1.5">
              <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest ml-1">Nombre del restaurante</label>
              <input
                autoFocus type="text" value={name} onChange={e => setName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') guardarDatos(); }}
                className="w-full bg-gray-50 border-2 border-transparent rounded-2xl py-3 px-4 text-gray-900 font-bold outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            {errorDatos && <p className="text-sm text-rose-600 font-bold mt-3">{errorDatos}</p>}
            <div className="flex gap-3 mt-8">
              <button onClick={cerrarEdicion} className="flex-1 py-3 rounded-2xl font-bold text-gray-500 bg-gray-100 hover:bg-gray-200">Cancelar</button>
              <button onClick={guardarDatos} disabled={guardandoDatos || !name.trim()} className="flex-[2] py-3 rounded-2xl font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2">
                {guardandoDatos ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />} Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {message && (
        <div className={`p-4 rounded-2xl text-sm font-bold border ${message.type === 'success' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-rose-50 text-rose-600 border-rose-100'}`}>
          {message.text}
        </div>
      )}

      {verResumen && (<>
      {!isSuper && (
        <p className="text-sm text-gray-500 font-medium">Modo de menú: <strong className="text-gray-800">{MENU_MODES.find(m => m.value === chain.menu_mode)?.title}</strong></p>
      )}

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-2xl font-black text-gray-900 tracking-tight">Resumen de ventas</h2>
            <p className="text-sm text-gray-500">Pedidos cerrados y ventas de todos los locales, y pedidos abiertos ahora.</p>
          </div>
          <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
            {PERIODS.map(p => (
              <button key={p.key} onClick={() => setPeriod(p.key)} className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-widest ${period === p.key ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500'}`}>{p.label}</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { label: 'Ventas', value: money((Object.values(summary) as { closed: number; sales: number; open: number }[]).reduce((a, x) => a + x.sales, 0)), icon: TrendingUp },
            { label: 'Pedidos cerrados', value: (Object.values(summary) as { closed: number; sales: number; open: number }[]).reduce((a, x) => a + x.closed, 0), icon: ShoppingBag },
            { label: 'Pedidos abiertos ahora', value: (Object.values(summary) as { closed: number; sales: number; open: number }[]).reduce((a, x) => a + x.open, 0), icon: Store },
          ].map(k => (
            <div key={k.label} className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 flex items-center gap-4">
              <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center"><k.icon size={22} /></div>
              <div><p className="text-[10px] font-black uppercase text-gray-400 tracking-widest">{k.label}</p><p className="text-2xl font-black text-gray-900">{k.value}</p></div>
            </div>
          ))}
        </div>
      </section>

      {chain?.id && (
        <div className="mb-10"><PlatformFeePanel
          chainId={chain.id}
          editable={isSuper}
          title="Comisión Gustati.app"
          subtitle={isSuper
            ? 'Rige para todos los locales del restaurante. Se liquida aparte; no se descuenta en Mercado Pago.'
            : 'Rige para todos tus locales. La define el equipo Gustati.app y se liquida aparte (no se descuenta en Mercado Pago).'}
        /></div>
      )}

      {isSuper && (<section className="bg-white rounded-[2.5rem] border border-gray-100 shadow-sm p-8 space-y-8">
        <div className="space-y-3">
          <div>
            <h2 className="text-lg font-black text-gray-900">Modo de menú</h2>
            <p className="text-sm text-gray-500">Define cómo se reparten el menú y los precios entre los locales. El stock y los pedidos siempre son de cada local.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {MENU_MODES.map(m => (
              <button
                key={m.value}
                type="button"
                onClick={() => setMenuMode(m.value)}
                className={`text-left p-5 rounded-2xl border-2 transition-all ${menuMode === m.value ? 'border-indigo-500 bg-indigo-50' : 'border-gray-100 hover:border-indigo-200'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-gray-900 text-sm">{m.title}</span>
                  {menuMode === m.value && <CheckCircle2 size={18} className="text-indigo-600 shrink-0" />}
                </div>
                <p className="text-xs text-gray-500 mt-2 leading-relaxed">{m.description}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            onClick={onSaveClick}
            disabled={saving || !modeChanged}
            className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-indigo-700 disabled:opacity-40 flex items-center gap-2 active:scale-95 transition-all"
          >
            {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />} Guardar cambios
          </button>
        </div>
      </section>)}

      </>)}

      {verLocales && (<section className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-gray-900 tracking-tight">Locales</h2>
            <p className="text-sm text-gray-500">{locales.length} {locales.length === 1 ? 'local' : 'locales'} en este restaurante.</p>
          </div>
          {canEditLocals && <button
            onClick={() => setShowNewLocal(true)}
            className="bg-indigo-600 text-white px-6 py-4 rounded-2xl font-black shadow-xl shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center gap-2 uppercase tracking-widest text-xs active:scale-95"
          >
            <Plus size={18} /> Nuevo local
          </button>}
        </div>

        {locales.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {locales.map(l => (
              <div
                key={l.id}
                onClick={() => navigate(`/super-admin/restaurant/${l.id}`)}
                className="group bg-white rounded-[2.5rem] p-8 border border-gray-100 shadow-sm hover:shadow-2xl hover:border-indigo-100 transition-all duration-500 flex flex-col cursor-pointer relative"
              >
                {canEditLocals && (
                  <div className="absolute top-5 right-5" onClick={e => e.stopPropagation()}>
                    <button
                      onClick={() => setMenuLocal(menuLocal === l.id ? null : l.id)}
                      className="p-2 rounded-xl text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-colors"
                      aria-label={`Acciones de ${l.name}`} aria-haspopup="menu" aria-expanded={menuLocal === l.id}
                    >
                      <MoreVertical size={20} />
                    </button>
                    {menuLocal === l.id && (
                      <div role="menu" className="absolute right-0 mt-1 w-48 bg-white border border-gray-100 rounded-xl shadow-xl py-1 z-20">
                        <button role="menuitem" onClick={() => { setMenuLocal(null); setToEdit(l); }} className="w-full text-left px-4 py-2.5 text-sm text-gray-800 hover:bg-gray-50 flex items-center gap-2"><Edit3 size={15} /> Editar datos</button>
                        <button role="menuitem" onClick={() => { setMenuLocal(null); setToDuplicate(l); }} className="w-full text-left px-4 py-2.5 text-sm text-gray-800 hover:bg-gray-50 flex items-center gap-2"><Copy size={15} /> Duplicar local</button>
                        <button role="menuitem" onClick={() => { setMenuLocal(null); setDeleteError(null); setToDelete({ kind: 'local', id: l.id, name: l.name }); }} className="w-full text-left px-4 py-2.5 text-sm text-rose-600 hover:bg-rose-50 flex items-center gap-2"><Trash2 size={15} /> Borrar local</button>
                      </div>
                    )}
                  </div>
                )}
                <div className="w-14 h-14 bg-gray-50 rounded-2xl overflow-hidden border border-gray-100 group-hover:border-indigo-200 transition-colors flex items-center justify-center mb-5">
                  {l.logo_url ? (
                    <img src={l.logo_url} alt={l.name} className="w-full h-full object-cover" />
                  ) : (
                    <Store size={22} className="text-indigo-400" />
                  )}
                </div>
                <h3 className="text-xl font-black text-gray-900 mb-1 group-hover:text-indigo-600 transition-colors leading-tight">{l.name}</h3>
                <div className="flex items-center gap-2 text-gray-400 text-[10px] font-black uppercase tracking-widest mb-1">
                  <MapPin size={10} className="shrink-0" /><span className="truncate">{l.address}</span>
                </div>
                <div className="flex items-center gap-2 text-indigo-600/60 text-[10px] font-black uppercase tracking-widest mb-3">
                  <Key size={10} className="shrink-0" /><span>Código: {l.access_code || '---'}</span>
                </div>
                <p className="text-xs text-gray-500 font-bold mb-5">
                  {money(summary[l.id]?.sales || 0)} · {summary[l.id]?.closed || 0} cerrados · {summary[l.id]?.open || 0} abiertos
                </p>
                <button className="mt-auto w-full bg-gray-50 text-gray-900 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-indigo-600 hover:text-white transition-all flex items-center justify-center gap-2 group/btn shadow-sm">
                  Administrar local <ExternalLink size={14} className="group-hover/btn:translate-x-1 group-hover/btn:-translate-y-1 transition-transform" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-20 text-center bg-white rounded-[3rem] border-2 border-dashed border-gray-100">
            <Store size={40} className="mx-auto text-gray-200 mb-4" />
            <p className="text-gray-400 font-bold">Este restaurante todavía no tiene locales.</p>
          </div>
        )}
      </section>)}

      {verResumen && canManageUsers && (
        <section className="bg-white rounded-3xl border border-gray-100 p-6 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-xl font-black text-gray-900 tracking-tight">Usuarios del restaurante</h2>
            <p className="text-sm text-gray-500">Crea administradores de local y perfiles de solo lectura, y elige a qué locales accede cada uno.</p>
          </div>
          <button onClick={() => navigate(`/super-admin/chain/${chainId}/users`)} className="px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-2">
            <Users size={18} /> Administrar usuarios
          </button>
        </section>
      )}

      {verResumen && isSuper && locales.length === 0 && (
        <div className="flex justify-end">
          <button onClick={() => { setDeleteError(null); setToDelete({ kind: 'chain', id: chain.id, name: chain.name }); }} className="px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest text-rose-500 hover:bg-rose-50 flex items-center gap-2">
            <Trash2 size={14} /> Borrar restaurante
          </button>
        </div>
      )}
    </div>
  );
};

export default ChainDetailsPage;
