import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Store, Plus, MapPin, Key, ExternalLink, Loader2, CheckCircle2, AlertTriangle, Save, X } from 'lucide-react';
import { supabase } from '../supabase';
import { Chain, MenuMode, MENU_MODES, Restaurant } from '../types';
import NewRestaurantModal from '../components/NewRestaurantModal';

// Restaurante (cadena): sus datos, el modo de menú y la lista de locales.
const ChainDetailsPage: React.FC = () => {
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
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => { if (chainId) load(); }, [chainId]);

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

      <div className="flex items-center gap-6">
        <button onClick={() => navigate('/super-admin')} className="p-4 bg-white border border-gray-100 rounded-2xl text-gray-400 hover:text-indigo-600 hover:shadow-lg transition-all">
          <ArrowLeft size={20} />
        </button>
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

      <section className="bg-white rounded-[2.5rem] border border-gray-100 shadow-sm p-8 space-y-8">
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
      </section>

      <section className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-gray-900 tracking-tight">Locales</h2>
            <p className="text-sm text-gray-500">{locales.length} {locales.length === 1 ? 'local' : 'locales'} en este restaurante.</p>
          </div>
          <button
            onClick={() => setShowNewLocal(true)}
            className="bg-indigo-600 text-white px-6 py-4 rounded-2xl font-black shadow-xl shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center gap-2 uppercase tracking-widest text-xs active:scale-95"
          >
            <Plus size={18} /> Nuevo local
          </button>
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
                <div className="flex items-center gap-2 text-indigo-600/60 text-[10px] font-black uppercase tracking-widest mb-6">
                  <Key size={10} className="shrink-0" /><span>Código: {l.access_code || '---'}</span>
                </div>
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
      </section>
    </div>
  );
};

export default ChainDetailsPage;
