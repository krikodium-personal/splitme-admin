import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Users, Loader2, Plus, Edit3, Trash2, X, Eye, Store, ShieldCheck } from 'lucide-react';
import { supabase } from '../supabase';

// Usuarios de un restaurante (cadena). El super admin crea cualquier rol; el administrador del restaurante
// crea administradores de local y perfiles de solo lectura dentro de su propio restaurante.
type Role = 'chain_admin' | 'branch_admin' | 'viewer';
interface UserRow { id: string; email: string | null; full_name: string | null; role: string; branch_id: string | null; chain_id: string | null; branch_ids: string[]; }
interface BranchRow { id: string; name: string; }

const ROLE_LABEL: Record<string, string> = {
  chain_admin: 'Administrador del restaurante',
  branch_admin: 'Administrador de local',
  viewer: 'Solo lectura',
};
const ROLE_STYLE: Record<string, string> = {
  chain_admin: 'bg-purple-100 text-purple-700',
  branch_admin: 'bg-indigo-100 text-indigo-700',
  viewer: 'bg-gray-100 text-gray-600',
};

const ChainUsersPage: React.FC<{ isSuper?: boolean }> = ({ isSuper = false }) => {
  const { chainId } = useParams<{ chainId: string }>();
  const navigate = useNavigate();
  const [chainName, setChainName] = useState('');
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<UserRow | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<UserRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('branch_admin');
  const [selected, setSelected] = useState<string[]>([]);

  const branchName = useMemo(() => Object.fromEntries(branches.map(b => [b.id, b.name])), [branches]);

  const load = async () => {
    if (!chainId) return;
    setLoading(true); setError(null);
    const db = supabase as any;
    const [c, b] = await Promise.all([
      db.from('chains').select('name').eq('id', chainId).single(),
      db.from('branches').select('id, name').eq('chain_id', chainId).order('name'),
    ]);
    setChainName(c.data?.name || '');
    const bl: BranchRow[] = b.data || [];
    setBranches(bl);
    const ids = bl.map(x => x.id);
    const filter = ids.length ? `chain_id.eq.${chainId},branch_id.in.(${ids.join(',')})` : `chain_id.eq.${chainId}`;
    const { data: ps, error: e } = await db.from('profiles').select('id, email, full_name, role, branch_id, chain_id').or(filter).order('full_name');
    if (e) { setError(e.message); setLoading(false); return; }
    // Locales de cada usuario (un administrador de local puede tener varios)
    const uids = (ps || []).map((p: any) => p.id);
    const { data: pbs } = uids.length ? await db.from('profile_branches').select('user_id, branch_id').in('user_id', uids) : { data: [] };
    const byUser: Record<string, string[]> = {};
    (pbs || []).forEach((r: any) => { (byUser[r.user_id] ||= []).push(r.branch_id); });
    setUsers((ps || []).map((p: any) => ({ ...p, branch_ids: byUser[p.id] || (p.branch_id ? [p.branch_id] : []) })));
    setLoading(false);
  };
  useEffect(() => { load(); }, [chainId]);

  const open = (u: UserRow | 'new') => {
    setEditing(u); setFormError(null);
    if (u === 'new') { setRole('branch_admin'); setSelected([]); }
    else { setRole(u.role as Role); setSelected(u.branch_ids); }
  };

  const call = async (body: Record<string, unknown>) => {
    const { data, error: e } = await supabase.functions.invoke('manage-user', { body });
    if (e) {
      let msg = e.message;
      try { const j = await (e as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sin detalle */ }
      throw new Error(msg);
    }
    if ((data as any)?.error) throw new Error((data as any).error);
    return data;
  };

  const save = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    const val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value?.trim() || '';
    const email = val('email'), full_name = val('full_name');
    const password = (f.elements.namedItem('password') as HTMLInputElement | null)?.value || '';
    const isNew = editing === 'new';
    if (isNew && (!email || password.length < 6)) { setFormError('Escribe un correo y una contraseña de al menos 6 caracteres.'); return; }
    const effRole = isNew ? role : (editing as UserRow).role;
    if (effRole === 'branch_admin' && selected.length === 0) { setFormError('Elige al menos un local.'); return; }
    setBusy(true); setFormError(null);
    try {
      if (isNew) {
        await call({ action: 'create', email, password, full_name: full_name || null, role, chain_id: chainId, branch_ids: role === 'chain_admin' ? [] : selected });
      } else if (editing) {
        const u = editing as UserRow;
        const body: Record<string, unknown> = { action: 'update', user_id: u.id, full_name: full_name || null };
        if (email && email !== u.email) body.email = email;
        if (password) body.password = password;
        if (u.role !== 'chain_admin') body.branch_ids = selected;
        await call(body);
      }
      setEditing(null);
      load();
    } catch (err: any) { setFormError(err?.message || 'No se pudo guardar.'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!toDelete) return;
    setBusy(true); setFormError(null);
    try { await call({ action: 'delete', user_id: toDelete.id }); setToDelete(null); load(); }
    catch (err: any) { setFormError(err?.message || 'No se pudo borrar.'); }
    finally { setBusy(false); }
  };

  const allowedRoles: Role[] = isSuper ? ['chain_admin', 'branch_admin', 'viewer'] : ['branch_admin', 'viewer'];
  const toggle = (id: string) => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const isNew = editing === 'new';
  const editRole = isNew ? role : (editing as UserRow | null)?.role;
  const showBranches = editRole === 'branch_admin' || editRole === 'viewer';

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-20">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate(`/super-admin/chain/${chainId}`)} className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Volver"><ArrowLeft size={24} className="text-gray-600" /></button>
          <div>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-3">
              <div className="w-12 h-12 bg-indigo-100 text-indigo-600 rounded-2xl flex items-center justify-center"><Users size={24} /></div>
              Usuarios
            </h1>
            <p className="text-sm text-gray-500 mt-1">{chainName ? `Personas con acceso a ${chainName}` : 'Cargando...'}</p>
          </div>
        </div>
        <button onClick={() => open('new')} className="bg-indigo-600 text-white px-6 py-3 rounded-xl font-black text-xs uppercase tracking-widest hover:bg-indigo-700 flex items-center gap-2 shadow-lg">
          <Plus size={18} /> Nuevo usuario
        </button>
      </div>

      {error && <p className="p-4 bg-rose-50 border border-rose-100 rounded-2xl text-rose-600 font-bold text-sm">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-24"><Loader2 className="animate-spin text-indigo-600" size={40} /></div>
      ) : users.length === 0 ? (
        <div className="bg-white rounded-[2.5rem] p-16 border border-gray-100 text-center text-gray-500 font-bold">Todavía no hay usuarios en este restaurante.</div>
      ) : (
        <div className="space-y-3">
          {users.map(u => {
            const protegido = u.role === 'chain_admin' && !isSuper;
            return (
              <div key={u.id} className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm flex items-center gap-4">
                <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center shrink-0">
                  {u.role === 'viewer' ? <Eye size={22} /> : u.role === 'chain_admin' ? <ShieldCheck size={22} /> : <Store size={22} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-black text-gray-900 truncate">{u.full_name || u.email || 'Sin nombre'}</p>
                  <p className="text-xs text-gray-400 truncate">{u.email}</p>
                  {u.role !== 'chain_admin' && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {u.branch_ids.length > 0 ? u.branch_ids.map(id => (
                        <button
                          key={id} type="button" onClick={() => navigate(`/super-admin/restaurant/${id}`)}
                          className="px-2.5 py-1 rounded-full text-xs font-medium bg-gray-50 text-gray-700 border border-gray-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition-colors flex items-center gap-1"
                          title="Ir a este local"
                        >
                          <Store size={12} /> {branchName[id] || '—'}
                        </button>
                      )) : (
                        <button
                          type="button" onClick={() => navigate(`/super-admin/chain/${chainId}/locals`)}
                          className="px-2.5 py-1 rounded-full text-xs font-medium bg-gray-50 text-gray-700 border border-gray-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition-colors flex items-center gap-1"
                          title="Ver los locales"
                        >
                          <Store size={12} /> Todos los locales
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest shrink-0 ${ROLE_STYLE[u.role] || 'bg-gray-100 text-gray-600'}`}>{ROLE_LABEL[u.role] || u.role}</span>
                {!protegido && (
                  <>
                    <button onClick={() => open(u)} className="p-2 hover:bg-gray-100 rounded-xl text-gray-500 hover:text-indigo-600" title="Editar"><Edit3 size={18} /></button>
                    <button onClick={() => { setFormError(null); setToDelete(u); }} className="p-2 hover:bg-rose-50 rounded-xl text-gray-400 hover:text-rose-600" title="Borrar"><Trash2 size={18} /></button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="bg-indigo-50/50 border border-indigo-100 rounded-2xl p-5 text-sm text-indigo-800 space-y-1">
        <p><strong>Administrador de local:</strong> gestiona pedidos, meseros y menú de los locales que elijas.</p>
        <p><strong>Solo lectura:</strong> ve la información del restaurante y de sus locales, pero no puede crear, editar ni borrar. Si no eliges locales, ve todos.</p>
      </div>

      {editing && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white rounded-[2.5rem] p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-black text-gray-900">{isNew ? 'Nuevo usuario' : 'Editar usuario'}</h3>
              <button onClick={() => setEditing(null)} className="p-2 hover:bg-gray-100 rounded-xl"><X size={20} /></button>
            </div>
            <form onSubmit={save} className="space-y-4">
              {formError && <p className="text-sm text-rose-600 font-bold">{formError}</p>}
              {isNew && (
                <div>
                  <label className="block text-xs font-black text-gray-500 uppercase mb-1">Rol</label>
                  <select value={role} onChange={e => setRole(e.target.value as Role)} className="w-full p-3 border border-gray-200 rounded-xl font-medium">
                    {allowedRoles.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-black text-gray-500 uppercase mb-1">Nombre</label>
                <input name="full_name" defaultValue={isNew ? '' : (editing as UserRow).full_name || ''} className="w-full p-3 border border-gray-200 rounded-xl font-medium" />
              </div>
              <div>
                <label className="block text-xs font-black text-gray-500 uppercase mb-1">Correo</label>
                <input name="email" type="email" required defaultValue={isNew ? '' : (editing as UserRow).email || ''} className="w-full p-3 border border-gray-200 rounded-xl font-medium" />
              </div>
              <div>
                <label className="block text-xs font-black text-gray-500 uppercase mb-1">{isNew ? 'Contraseña (mín. 6)' : 'Nueva contraseña (opcional)'}</label>
                <input name="password" type="password" minLength={6} required={isNew} autoComplete="new-password" className="w-full p-3 border border-gray-200 rounded-xl font-medium" />
              </div>
              {showBranches && (
                <div>
                  <label className="block text-xs font-black text-gray-500 uppercase mb-2">{editRole === 'viewer' ? 'Locales que puede ver (vacío = todos)' : 'Locales que administra'}</label>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {branches.map(b => (
                      <label key={b.id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-xl cursor-pointer hover:bg-gray-50">
                        <input type="checkbox" checked={selected.includes(b.id)} onChange={() => toggle(b.id)} className="w-4 h-4 accent-indigo-600" />
                        <span className="font-bold text-sm text-gray-800">{b.name}</span>
                      </label>
                    ))}
                    {branches.length === 0 && <p className="text-sm text-gray-400">Primero crea un local.</p>}
                  </div>
                </div>
              )}
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="flex-1 py-3 rounded-xl font-black text-gray-600 border border-gray-200 hover:bg-gray-50">Cancelar</button>
                <button type="submit" disabled={busy} className="flex-1 py-3 rounded-xl font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-70">
                  {busy ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toDelete && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-white rounded-[2rem] p-8 shadow-2xl space-y-4">
            <h3 className="text-xl font-black text-gray-900">¿Borrar usuario?</h3>
            <p className="text-sm text-gray-600">Se borrará a <strong>{toDelete.full_name || toDelete.email}</strong> y dejará de poder entrar. Esta acción no se puede deshacer.</p>
            {formError && <p className="text-sm text-rose-600 font-bold">{formError}</p>}
            <div className="flex gap-3">
              <button onClick={() => setToDelete(null)} className="flex-1 py-3 rounded-xl font-black text-gray-600 border border-gray-200 hover:bg-gray-50">Cancelar</button>
              <button onClick={remove} disabled={busy} className="flex-1 py-3 rounded-xl font-black text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-70">
                {busy ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'Sí, borrar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChainUsersPage;
