
import React, { useState } from 'react';
import { supabase } from '../supabase';
import { useNavigate } from 'react-router-dom';
import { Lock, Mail, Loader2, AlertCircle, ShieldCheck, Zap, Eye, EyeOff, Moon, Sun } from 'lucide-react';
import logoIso from '../assets/gustati-isologo-naranja.svg';
import logoClaro from '../assets/gustati-wordmark-claro.svg';
import logoOscuro from '../assets/gustati-wordmark-oscuro.svg';
import '../skin.css';

// Accesos rápidos para pruebas: solo existen al correr el panel en local (npm run dev) y leen las cuentas de
// VITE_DEV_LOGINS en .env.local (fuera de git). Nunca viajan en el código publicado.
interface AccesoRapido { label: string; email: string; password: string; }
const ACCESOS: AccesoRapido[] = (() => {
  if (!import.meta.env.DEV) return [];
  try { return JSON.parse(import.meta.env.VITE_DEV_LOGINS || '[]'); } catch { return []; }
})();

const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const [oscuro, setOscuro] = useState(() => {
    try { return localStorage.getItem('splitme-admin-tema') === 'oscuro'; } catch { return false; }
  });
  const alternarTema = () => setOscuro(prev => {
    const next = !prev;
    try { localStorage.setItem('splitme-admin-tema', next ? 'oscuro' : 'claro'); } catch { /* sin storage */ }
    return next;
  });

  const handleQuickLogin = (a: AccesoRapido) => { setEmail(a.email); setPassword(a.password); };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      // 1. Autenticación mediante Supabase Auth
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (authError) throw authError;
      if (!authData.user) throw new Error("No se pudo recuperar la información del usuario.");

      // 2. Obtener el perfil usando el UID (id) del usuario autenticado
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('role, branch_id, chain_id')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profileError) {
        console.error("Error técnico al consultar perfiles:", profileError);
        throw new Error("Error al consultar la base de datos de perfiles.");
      }

      // 3. Validación de existencia de perfil
      if (!profile) {
        setError("Usuario autenticado, pero sin rol asignado. Contacta al soporte.");
        await supabase.auth.signOut();
        setLoading(false);
        return;
      }

      // 4. Redirección basada en el rol del perfil
      if (profile.role === 'super_admin') {
        navigate('/super-admin');
      } else if (profile.role === 'chain_admin' || profile.role === 'viewer') {
        if (!profile.chain_id) {
          setError("Acceso denegado: perfil sin restaurante asignado.");
          await supabase.auth.signOut();
        } else {
          navigate(`/super-admin/chain/${profile.chain_id}`);
        }
      } else if (profile.role === 'branch_admin') {
        if (!profile.branch_id && profile.chain_id) {
          // Administrador a nivel restaurante: entra al panel de su restaurante
          navigate(`/super-admin/chain/${profile.chain_id}`);
        } else if (!profile.branch_id) {
          setError("Acceso denegado: Administrador de restaurante sin local asignado.");
          await supabase.auth.signOut();
        } else {
          navigate('/');
        }
      } else {
        await supabase.auth.signOut();
        throw new Error("Acceso denegado: El rol asignado no es administrativo.");
      }

    } catch (err: any) {
      console.error("Login catch:", err);
      setError(err.message || 'Error al iniciar sesión');
    } finally {
      setLoading(false);
    }
  };

  const campo = 'w-full bg-gray-50 border border-gray-100 rounded-2xl py-4 pl-12 text-gray-900 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-medium';
  return (
    <div className={`gskin min-h-screen bg-gray-50 flex items-center justify-center p-6 relative ${oscuro ? 'tema-oscuro' : ''}`}>
      <button
        type="button"
        onClick={alternarTema}
        className="absolute top-5 right-5 p-2 hover:bg-gray-100 rounded-lg transition-colors text-gray-500"
        aria-label={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
        title={oscuro ? 'Modo claro' : 'Modo oscuro'}
      >
        {oscuro ? <Sun size={20} /> : <Moon size={20} />}
      </button>

      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <img src={logoIso} alt="" className="h-20 w-20 select-none" />
          <img src={oscuro ? logoOscuro : logoClaro} alt="Gustati.app" className="h-9 w-auto select-none mt-5" />
          <p className="text-gray-700 text-base mt-2">Pide, comparte y disfruta</p>
          <p className="text-gray-500 text-sm mt-5">Panel de administración</p>
        </div>

        <div className="bg-white border border-gray-100 p-8 rounded-[2.5rem] shadow-xl">
          <form onSubmit={handleLogin} className="space-y-5">
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-500 ml-1">Correo</label>
              <div className="relative">
                <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@restaurante.com" autoComplete="username" className={`${campo} pr-4`} />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-500 ml-1">Contraseña</label>
              <div className="relative">
                <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                <input type={showPassword ? 'text' : 'password'} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" className={`${campo} pr-12`} />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="bg-rose-50 border border-rose-100 p-4 rounded-2xl flex items-center gap-3 text-rose-600">
                <AlertCircle size={20} className="shrink-0" />
                <p className="text-sm font-medium leading-tight">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-bold shadow-lg hover:bg-indigo-700 transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-3"
            >
              {loading ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
              Acceder al panel
            </button>
          </form>

          {ACCESOS.length > 0 && (
            <div className="mt-8 pt-6 border-t border-gray-100">
              <p className="text-center text-xs text-gray-400 mb-3 flex items-center justify-center gap-2">
                <Zap size={12} className="text-amber-500" /> Pruebas en local: autocompletar
              </p>
              <div className="grid grid-cols-2 gap-2">
                {ACCESOS.map(a => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => handleQuickLogin(a)}
                    className="bg-gray-50 border border-gray-100 hover:border-indigo-200 hover:bg-white px-3 py-3 rounded-xl text-sm font-medium text-gray-700 transition-all"
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-gray-400 text-xs mt-8">© 2026 Gustati.app</p>
      </div>
    </div>
  );
};

export default LoginPage;
