import React, { useState } from 'react';
import { X, Save, Loader2, MapPin } from 'lucide-react';

export interface LocalOption { id: string; name: string; address?: string | null }

interface Props {
  title: string;
  locales: LocalOption[];
  /** Locales elegidos; vacío = todos los locales del restaurante */
  selectedIds: string[];
  saving?: boolean;
  onSave: (ids: string[]) => void;
  onClose: () => void;
}

// Alcance de un banner o una promoción del restaurante: todos los locales o solo algunos
const LocalesScopeModal: React.FC<Props> = ({ title, locales, selectedIds, saving, onSave, onClose }) => {
  const [all, setAll] = useState(selectedIds.length === 0 || selectedIds.length === locales.length);
  const [ids, setIds] = useState<Set<string>>(new Set(selectedIds));

  const toggle = (id: string) => setIds(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const canSave = all || ids.size > 0;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-white rounded-[2rem] p-8 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-5">
          <div>
            <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest">¿En qué locales se muestra?</p>
            <h3 className="text-xl font-black text-gray-900">{title}</h3>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-900"><X size={20} /></button>
        </div>

        <div className="space-y-2">
          <label className={`flex items-center gap-3 p-3 rounded-2xl border-2 cursor-pointer ${all ? 'border-indigo-500 bg-indigo-50' : 'border-gray-100'}`}>
            <input type="radio" checked={all} onChange={() => setAll(true)} />
            <span className="text-sm font-bold text-gray-800">Todos los locales ({locales.length})</span>
          </label>
          <label className={`flex items-center gap-3 p-3 rounded-2xl border-2 cursor-pointer ${!all ? 'border-indigo-500 bg-indigo-50' : 'border-gray-100'}`}>
            <input type="radio" checked={!all} onChange={() => setAll(false)} />
            <span className="text-sm font-bold text-gray-800">Solo algunos locales</span>
          </label>
          {!all && (
            <div className="max-h-56 overflow-y-auto border border-gray-100 rounded-2xl divide-y divide-gray-100">
              {locales.map(l => (
                <label key={l.id} className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" checked={ids.has(l.id)} onChange={() => toggle(l.id)} />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-800 truncate">{l.name}</p>
                    {l.address && <p className="text-[11px] text-gray-400 flex items-center gap-1 truncate"><MapPin size={10} />{l.address}</p>}
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 py-3 rounded-2xl font-bold text-gray-500 bg-gray-100 hover:bg-gray-200">Cancelar</button>
          <button
            onClick={() => onSave(all || ids.size === locales.length ? [] : [...ids])}
            disabled={!canSave || saving}
            className="flex-[2] py-3 rounded-2xl font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />} Guardar
          </button>
        </div>
      </div>
    </div>
  );
};

export default LocalesScopeModal;
