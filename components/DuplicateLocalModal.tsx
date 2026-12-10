import React, { useRef, useState } from 'react';
import { X, Loader2, Copy, Info, Camera } from 'lucide-react';
import { supabase } from '../supabase';
import { MenuMode, Restaurant } from '../types';
import AddressPicker, { AddressValue } from './AddressPicker';

interface Props {
  local: Restaurant;
  menuMode: MenuMode;
  onClose: () => void;
  onDone: (nuevo: { id: string; name: string; access_code?: string }) => void;
}

// Duplica un local dentro del mismo restaurante: el logo, las redes y el contacto se copian siempre;
// se pide una dirección nueva y se elige qué más copiar.
const DuplicateLocalModal: React.FC<Props> = ({ local, menuMode, onClose, onDone }) => {
  const perLocal = menuMode === 'per_local';
  const [name, setName] = useState(local.name);
  const [addr, setAddr] = useState<AddressValue>({ address: '', lat: null, lng: null, placeId: null });
  const [tables, setTables] = useState(true);
  const [menu, setMenu] = useState(true);
  const [promos, setPromos] = useState(true);
  const [fees, setFees] = useState(true);
  const [logoUrl, setLogoUrl] = useState<string | null>(local.logo_url || null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // En menú propio, los banners y promociones apuntan a categorías y platos del local: sin menú no se pueden copiar.
  const promosPosibles = !perLocal || menu;

  const elegirLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { setError('Imagen demasiado grande (máx 2MB)'); return; }
    setLogoFile(f); setError(null);
    const reader = new FileReader();
    reader.onloadend = () => setLogoUrl(reader.result as string);
    reader.readAsDataURL(f);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !addr.address.trim()) { setError('El nombre y la dirección son obligatorios.'); return; }
    setBusy(true); setError(null);
    const { data: id, error: err } = await (supabase as any).rpc('duplicate_branch', {
      p_source: local.id, p_name: name.trim(), p_address: addr.address.trim(),
      p_opts: { tables, menu, promos: promos && promosPosibles, fees },
    });
    if (err) { setBusy(false); setError(err.message || 'No se pudo duplicar el local.'); return; }
    if (logoFile) {
      const nombre = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${logoFile.name.split('.').pop()}`;
      const { error: upErr } = await supabase.storage.from('logos').upload(nombre, logoFile);
      if (!upErr) {
        const { data: u } = supabase.storage.from('logos').getPublicUrl(nombre);
        await (supabase as any).from('branches').update({ logo_url: u.publicUrl }).eq('id', id);
      }
    }
    if (addr.lat != null) await (supabase as any).from('branches').update({ lat: addr.lat, lng: addr.lng, place_id: addr.placeId }).eq('id', id);
    const { data: nuevo } = await (supabase as any).from('branches').select('id, name, access_code').eq('id', id).single();
    setBusy(false);
    onDone(nuevo || { id, name: name.trim() });
  };

  const opciones: { key: string; checked: boolean; set: (v: boolean) => void; title: string; text: string; disabled?: boolean }[] = [
    { key: 'tables', checked: tables, set: setTables, title: 'Mesas y plano del salón', text: 'Las mismas mesas y su disposición. Los meseros no se copian.' },
    {
      key: 'menu', checked: menu, set: setMenu,
      title: perLocal ? 'Menú del local' : 'Precios, disponibilidad y stock del local',
      text: perLocal
        ? 'Categorías, platos, variantes y precios. Este restaurante usa un menú propio en cada local.'
        : 'El menú ya es central y se comparte. Se copian los precios, la disponibilidad y el stock propios de este local.',
    },
    {
      key: 'promos', checked: promos && promosPosibles, set: setPromos, disabled: !promosPosibles,
      title: 'Banners y promociones', text: promosPosibles ? 'Los banners y promociones propios del local.' : 'Requiere copiar el menú del local.',
    },
    { key: 'fees', checked: fees, set: setFees, title: 'Comisión Gustati.app', text: 'Los tramos de comisión por volumen del local original.' },
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-white rounded-[2.5rem] p-8 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white"><Copy size={20} /></div>
            <h2 className="text-2xl font-black text-gray-900 tracking-tight">Duplicar local</h2>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-900" aria-label="Cerrar"><X size={24} /></button>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-2xl">
            <button type="button" onClick={() => fileRef.current?.click()} className="relative group shrink-0" aria-label="Cambiar logo">
              <span className="w-16 h-16 rounded-full overflow-hidden border-2 border-indigo-50 bg-white flex items-center justify-center">
                {logoUrl ? <img src={logoUrl} alt="" className="w-full h-full object-cover" /> : <Camera size={22} className="text-gray-300" />}
              </span>
              <span className="absolute inset-0 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Camera size={18} className="text-white" /></span>
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={elegirLogo} />
            <p className="text-sm text-gray-600">Se crea a partir de <strong className="text-gray-900">{local.name}</strong>, con su mismo logo, redes y correo de contacto. Pulsa el logo para cambiarlo.</p>
          </div>

          <div>
            <label className="block text-xs font-black text-gray-500 uppercase mb-1">Dirección del nuevo local</label>
            <AddressPicker value={addr} onChange={setAddr} inputClassName="w-full p-3 pl-11 pr-10 border border-gray-200 rounded-xl font-medium" />
          </div>
          <div>
            <label className="block text-xs font-black text-gray-500 uppercase mb-1">Nombre</label>
            <input value={name} onChange={e => setName(e.target.value)} required className="w-full p-3 border border-gray-200 rounded-xl font-medium" />
          </div>

          <div>
            <p className="text-xs font-black text-gray-500 uppercase mb-2">¿Qué quieres copiar?</p>
            <div className="space-y-2">
              {opciones.map(o => (
                <label key={o.key} className={`flex items-start gap-3 p-3 border rounded-xl ${o.disabled ? 'opacity-50 border-gray-100' : 'border-gray-100 cursor-pointer hover:bg-gray-50'}`}>
                  <input type="checkbox" checked={o.checked} disabled={o.disabled} onChange={e => o.set(e.target.checked)} className="mt-1 w-4 h-4 accent-indigo-600" />
                  <span><span className="block font-bold text-sm text-gray-800">{o.title}</span><span className="block text-xs text-gray-500">{o.text}</span></span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs text-gray-500 bg-indigo-50/60 border border-indigo-100 rounded-xl p-3">
            <Info size={16} className="text-indigo-500 shrink-0 mt-0.5" />
            <p>No se copian los pedidos, los meseros, los usuarios ni la conexión de Mercado Pago. El código de acceso se genera nuevo. Después puedes agregar los usuarios del local en «Usuarios».</p>
          </div>

          {error && <p className="text-sm text-rose-600 font-bold">{error}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="flex-1 py-3 rounded-xl font-black text-gray-600 border border-gray-200 hover:bg-gray-50">Cancelar</button>
            <button type="submit" disabled={busy} className="flex-1 py-3 rounded-xl font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-70 flex items-center justify-center gap-2">
              {busy ? <><Loader2 size={18} className="animate-spin" /> Duplicando…</> : 'Duplicar local'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default DuplicateLocalModal;
