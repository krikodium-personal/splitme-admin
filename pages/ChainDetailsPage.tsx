import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Store, Plus, MapPin, Key, ExternalLink, Loader2, CheckCircle2, AlertTriangle, Save, X, Trash2, Users, TrendingUp, ShoppingBag } from 'lucide-react';
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '../supabase';
import { Chain, MenuMode, MENU_MODES, Restaurant } from '../types';
import NewRestaurantModal from '../components/NewRestaurantModal';

// Restaurante (cadena): sus datos, el modo de menú y la lista de locales.
const PERIODS = [
  { key: '7', label: '7 días', days: 7 },
  { key: '30', label: '30 días', days: 30 },
  { key: '365', label: 'Año', days: 365 },
];
const money = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;

// Solo el super admin cambia el modo de menú, crea o borra locales y administra a los administradores del restaurante.
const ChainDetailsPage: React.FC<{ isSuper?: boolean }> = ({ isSuper = true }) => {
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
  const [admins, setAdmins] = useState<any[]>([]);
  const [showAdminForm, setShowAdminForm] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<{ kind: 'local' | 'chain'; id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => { if (chainId) load(); }, [chainId]);
  useEffect(() => {
    if (!chainId) return;
    const days = PERIODS.find(p => p.key === period)!.days;
    const from = new Date(Date.now() - days * 86400000).toISOString();
    (supabase as any).rpc('chain_sales_summary', { p_chain: chainId, p_from: from }).then(({ data }: any) => {
      const m: Record<string, { closed: number; sales: number; open: number }> = {};
      (data || []).forEach((r: any) => { m[r.restaurant_id] = { closed: Number(r.closed_orders), sales: Number(r.sales), open: Number(r.open_orders) }; });
      setSummary(m);
    });
  }, [chainId, period]);
  const loadAdmins = async () => {
    if (!isSuper || !chainId) return;
    const { data } = await (supabase as any).from('profiles').select('id, full_name').eq('chain_id', chainId).is('restaurant_id', null).order('full_name');
    setAdmins(data || []);
  };
  useEffect(() => { loadAdmins(); }, [chainId, isSuper]);

  const createAdmin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    const email = (f.elements.namedItem('email') as HTMLInputElement).value.trim();
    const password = (f.elements.namedItem('password') as HTMLInputElement).value;
    const full_name = (f.elements.namedItem('full_name') as HTMLInputElement).value.trim();
    if (!email || password.length < 6) { setAdminError('Escribe un correo y una contraseña de al menos 6 caracteres.'); return; }
    if (locales.length === 0) { setAdminError('Primero crea al menos un local.'); return; }
    setAdminBusy(true); setAdminError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/create-admin-user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}`, apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ email, password, full_name: full_name || null, restaurant_id: locales[0].id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) { setAdminError(data?.error || `Error ${res.status}`); return; }
      // El usuario se crea ligado a un local; se pasa a nivel restaurante (ve todos sus locales)
      const uid = data?.user?.id || data?.user_id || data?.id;
      const q = (supabase as any).from('profiles').update({ restaurant_id: null, chain_id: chain!.id });
      const { error } = uid ? await q.eq('id', uid) : await q.eq('full_name', full_name).eq('restaurant_id', locales[0].id);
      if (error) { setAdminError(`El usuario se creó, pero no se pudo pasar a nivel restaurante: ${error.message}`); return; }
      setShowAdminForm(false);
      loadAdmins();
    } catch (err: any) {
      setAdminError(err?.message || 'No se pudo crear el administrador.');
    } finally { setAdminBusy(false); }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true); setDeleteError(null);
    const db = supabase as any;
    if (toDelete.kind === 'local') {
      const [a, b] = await Promise.all([
        db.from('orders').select('id', { count: 'exact', head: true }).eq('restaurant_id', toDelete.id),
        db.from('orders_archive').select('id', { count: 'exact', head: true }).eq('restaurant_id', toDelete.id),
      ]);
      if ((a.count || 0) + (b.count || 0) > 0) {
        setDeleting(false);
        setDeleteError('Este local tiene pedidos registrados y no se puede borrar sin perder su historial de ventas.');
        return;
      }
    }
    const { data: removed, error } = await db.from(toDelete.kind === 'local' ? 'restaurants' : 'chains').delete().eq('id', toDelete.id).select('id');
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
      supabase.from('restaurants').select('*').eq('chain_id', chainId).order('name'),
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
  const nameChanged = !!chain && name.trim() !== chain.name;

  const save = async () => {
    if (!chain || !name.trim()) return;
    setSaving(true);
    setMessage(null);
    const { error } = await supabase.from('chains').update({ name: name.trim(), menu_mode: menuMode }).eq('id', chain.id);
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
      <NewRestaurantModal isOpen={showNewLocal} chainId={chain.id} onClose={() => setShowNewLocal(false)} onSuccess={load} />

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
            <h1 className="text-4xl font-black text-gray-900 tracking-tighter truncate">{chain.name}</h1>
          </div>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-2xl text-sm font-bold border ${message.type === 'success' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-rose-50 text-rose-600 border-rose-100'}`}>
          {message.text}
        </div>
      )}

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

      {isSuper && (<section className="bg-white rounded-[2.5rem] border border-gray-100 shadow-sm p-8 space-y-8">
        <div className="space-y-1.5 max-w-md">
          <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest ml-1">Nombre del restaurante</label>
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            className="w-full bg-gray-50 border-2 border-transparent rounded-2xl py-4 px-4 text-gray-900 font-bold outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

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
            disabled={saving || !name.trim() || (!modeChanged && !nameChanged)}
            className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-indigo-700 disabled:opacity-40 flex items-center gap-2 active:scale-95 transition-all"
          >
            {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />} Guardar cambios
          </button>
        </div>
      </section>)}

      <section className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-gray-900 tracking-tight">Locales</h2>
            <p className="text-sm text-gray-500">{locales.length} {locales.length === 1 ? 'local' : 'locales'} en este restaurante.</p>
          </div>
          {isSuper && <button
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
                className="group bg-white rounded-[2.5rem] p-8 border border-gray-100 shadow-sm hover:shadow-2xl hover:border-indigo-100 transition-all duration-500 flex flex-col cursor-pointer"
              >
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
                {isSuper && (
                  <button
                    onClick={e => { e.stopPropagation(); setDeleteError(null); setToDelete({ kind: 'local', id: l.id, name: l.name }); }}
                    className="mt-2 w-full py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest text-rose-500 hover:bg-rose-50 transition-colors flex items-center justify-center gap-2"
                  >
                    <Trash2 size={14} /> Borrar local
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="py-20 text-center bg-white rounded-[3rem] border-2 border-dashed border-gray-100">
            <Store size={40} className="mx-auto text-gray-200 mb-4" />
            <p className="text-gray-400 font-bold">Este restaurante todavía no tiene locales.</p>
          </div>
        )}
      </section>

      {isSuper && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-black text-gray-900 tracking-tight">Administradores del restaurante</h2>
              <p className="text-sm text-gray-500">Ven y gestionan todos los locales. Los administradores de un solo local se crean en la sección Usuarios de cada local.</p>
            </div>
            <button onClick={() => { setShowAdminForm(v => !v); setAdminError(null); }} className="px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest bg-gray-100 text-gray-700 hover:bg-gray-200 flex items-center gap-2">
              <Users size={18} /> Nuevo administrador
            </button>
          </div>
          {showAdminForm && (
            <form onSubmit={createAdmin} className="bg-white rounded-3xl border border-gray-100 p-6 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <input name="full_name" placeholder="Nombre" className="bg-gray-50 rounded-xl py-3 px-4 font-bold outline-none focus:ring-2 focus:ring-indigo-500" />
              <input name="email" type="email" placeholder="Correo" required className="bg-gray-50 rounded-xl py-3 px-4 font-bold outline-none focus:ring-2 focus:ring-indigo-500" />
              <input name="password" type="password" placeholder="Contraseña (mín. 6)" required className="bg-gray-50 rounded-xl py-3 px-4 font-bold outline-none focus:ring-2 focus:ring-indigo-500" />
              <button disabled={adminBusy} className="py-3 rounded-xl bg-indigo-600 text-white font-black text-xs uppercase tracking-widest disabled:opacity-50 flex items-center justify-center gap-2">
                {adminBusy && <Loader2 size={16} className="animate-spin" />} Crear
              </button>
              {adminError && <p className="md:col-span-4 text-sm text-rose-600 font-bold">{adminError}</p>}
            </form>
          )}
          {admins.length > 0 ? (
            <div className="bg-white rounded-3xl border border-gray-100 divide-y divide-gray-50">
              {admins.map(a => <p key={a.id} className="px-6 py-4 font-bold text-gray-800">{a.full_name || 'Administrador'}</p>)}
            </div>
          ) : <p className="text-sm text-gray-400 font-medium">Todavía no hay administradores a nivel restaurante.</p>}
        </section>
      )}

      {isSuper && locales.length === 0 && (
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
