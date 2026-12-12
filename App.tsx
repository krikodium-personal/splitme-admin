
import React, { useState, useEffect, useRef, createContext, useContext } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation, useNavigate, useParams, Navigate } from 'react-router-dom';
import { 
  LayoutDashboard, PlusCircle, List, Settings, LogOut, ShoppingBag,
  Eye, Store, Users, Grid, AlertTriangle, Loader2, Globe, ShieldCheck, RefreshCw,
  MessageSquareQuote, BarChart3, Bell, X, CheckCircle2, DollarSign, Menu, FolderTree, Image, BrainCircuit, Percent, Moon, Sun, ChevronDown, Check
  , ChevronRight
} from 'lucide-react';
import CreateItemPage from './pages/CreateItemPage';
import MenuListPage from './pages/MenuListPage';
import SettingsPage from './pages/SettingsPage';
import MenuStructurePage from './pages/MenuStructurePage';
import OrdersPage from './pages/OrdersPage';
import WaitersPage from './pages/WaitersPage';
import TablesPage from './pages/TablesPage';
import LoginPage from './pages/LoginPage';
import SuperAdminPage from './pages/SuperAdminPage';
import { setChainScope } from './lib/menuScope';
import { MenuMode } from './types';
import ChainDetailsPage from './pages/ChainDetailsPage';
import ChainUsersPage from './pages/ChainUsersPage';
import RestaurantDetailsPage from './pages/RestaurantDetailsPage';
import RestaurantUsersPage from './pages/RestaurantUsersPage';
import DashboardPage from './pages/DashboardPage';
import FeedbackPage from './pages/FeedbackPage';
import BannersPage from './pages/BannersPage';
import PromotionsPage from './pages/PromotionsPage';
import AiAnalysisPage from './pages/AiAnalysisPage';
import BusinessAnalysis from './components/BusinessAnalysis';
import MiCuentaPage from './pages/MiCuentaPage';
import { Restaurant, Profile, setGlobalRestaurant, CURRENT_RESTAURANT, isChainLevel } from './types';
import { isSupabaseConfigured, supabase } from './supabase';
import logoClaro from './assets/gustati-wordmark-slogan-claro.svg';
import logoOscuro from './assets/gustati-wordmark-slogan-oscuro.svg';
import logoIso from './assets/gustati-isologo-naranja.svg';
import logoHorizClaro from './assets/gustati-horizontal-compacto-sin-slogan-claro.svg';
import logoHorizOscuro from './assets/gustati-horizontal-compacto-sin-slogan-oscuro.svg';
import './skin.css';

interface PaymentToast {
  id: string;
  amount: number;
  dinerName?: string;
}

// Contexto para compartir el estado de nuevos batches
interface NewBatchesContextType {
  newBatchesByOrder: Set<string>;
  clearNewBatches: () => void;
  clearNewBatchForOrder: (orderId: string) => void;
}

const NewBatchesContext = createContext<NewBatchesContextType>({
  newBatchesByOrder: new Set(),
  clearNewBatches: () => {},
  clearNewBatchForOrder: () => {}
});

const SidebarLink = ({ to, icon: Icon, label, badgeCount, onNavigate, onMobileClick, active }: { to: string, icon: any, label: string, badgeCount?: number, onNavigate?: () => void, onMobileClick?: () => void, active?: boolean }) => {
  const location = useLocation();
  const isActive = active ?? location.pathname === to;
  const hasBadge = badgeCount !== undefined && badgeCount > 0;
  
  return (
    <Link 
      to={to} 
      onClick={() => {
        if (onNavigate) {
          onNavigate();
        }
        if (onMobileClick) {
          onMobileClick();
        }
      }}
      className={`flex items-center space-x-3 px-4 py-3 rounded-xl transition-all relative ${isActive ? 'bg-indigo-600 text-white shadow-lg' : 'text-gray-500 hover:bg-indigo-50 hover:text-indigo-600'}`}
    >
      <Icon size={20} />
      <span className="font-medium text-sm">{label}</span>
      {hasBadge && (
        <span className="absolute top-2 right-2 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse"></span>
      )}
    </Link>
  );
};

// Restaurante que el super admin está administrando: se recuerda en la sesión del navegador para que las
// pantallas del restaurante (/orders, /menu, ...) sigan sabiendo cuál es al navegar o recargar.
const MANAGED_KEY = 'splitme_managed_restaurant';
const readManagedId = (): string | null => { try { return sessionStorage.getItem(MANAGED_KEY); } catch { return null; } };
const writeManagedId = (id: string) => { try { sessionStorage.setItem(MANAGED_KEY, id); } catch { /* sin storage */ } };

// Perfil de solo lectura: además de que la base de datos rechaza las escrituras, se frenan aquí los botones de acción.
const ACCION_ESCRITURA = /\b(crear|nuev[oa]s?|añadir|agregar|editar|eliminar|borrar|guardar|cobrar|archivar|publicar|subir|importar|activar|desactivar|conectar|desconectar|cerrar mesa|cancelar pedido|reabrir|asignar|enviar|restaurar)\b/i;
const avisoSoloLectura = () => window.alert('Tu perfil es de solo lectura: no puedes hacer cambios.');
const bloquearEscritura = (e: React.MouseEvent) => {
  const el = (e.target as HTMLElement).closest('button, [role="button"]') as HTMLElement | null;
  if (!el) return;
  const texto = `${el.textContent || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`;
  if (ACCION_ESCRITURA.test(texto)) { e.preventDefault(); e.stopPropagation(); avisoSoloLectura(); }
};

const BRANCH_KEY = 'gustati_branch_activo';
const Layout: React.FC<{ children: React.ReactNode, profile: Profile | null, restaurant: Restaurant | null, branchOptions?: { id: string; name: string }[] }> = ({ children, profile, restaurant: ownRestaurant, branchOptions = [] }) => {
  const location = useLocation();
  // Administrador a nivel restaurante: ve todos los locales de su restaurante, pero no el panel global
  const isChainAdmin = isChainLevel(profile);
  const isSuper = profile?.role === 'super_admin' || isChainAdmin;
  const isViewer = profile?.role === 'viewer';
  const canManageUsers = profile?.role === 'super_admin' || profile?.role === 'chain_admin';
  const restaurantIdFromPath = location.pathname.match(/^\/super-admin\/restaurant\/([^/]+)/)?.[1];
  // El super admin ve las pantallas del restaurante fuera de /super-admin (rutas /orders, /menu, ...)
  const isRestaurantRoute = isSuper && !location.pathname.startsWith('/super-admin');
  // Pantallas de un restaurante (cadena): /super-admin/chain/:id y su menú central
  const chainIdFromPath = isSuper ? location.pathname.match(/^\/super-admin\/chain\/([^/]+)/)?.[1] : undefined;
  const isChainMenuRoute = !!chainIdFromPath && /^\/super-admin\/chain\/[^/]+\/(menu|create|edit|menu-structure|banners|promotions)/.test(location.pathname);
  const [chainInfo, setChainInfo] = useState<{ id: string; name: string; menu_mode: MenuMode; logo_url?: string | null } | null>(null);
  useEffect(() => {
    if (!chainIdFromPath) { setChainInfo(null); return; }
    supabase.from('chains').select('id, name, menu_mode, logo_url').eq('id', chainIdFromPath).single()
      .then(({ data }: any) => setChainInfo(data || null));
  }, [chainIdFromPath, location.pathname]);
  // El alcance del menú (central o de un local) se fija al dibujar, antes que las pantallas que lo leen
  setChainScope(isChainMenuRoute && chainInfo?.id === chainIdFromPath ? { chainId: chainInfo!.id, mode: chainInfo!.menu_mode } : null);
  const managedId = isSuper ? (restaurantIdFromPath ?? (isRestaurantRoute ? readManagedId() : null)) : null;
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  // Para el super admin, el restaurante "actual" es el que está administrando; para el resto, el suyo
  const restaurant = isSuper ? selectedRestaurant : ownRestaurant;
  const [toasts, setToasts] = useState<PaymentToast[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Modo oscuro del panel: se guarda en el navegador. Por defecto claro, como hasta ahora.
  const [oscuro, setOscuro] = useState(() => {
    try { return localStorage.getItem('splitme-admin-tema') === 'oscuro'; } catch { return false; }
  });
  const alternarTema = () => {
    setOscuro(prev => {
      const next = !prev;
      try { localStorage.setItem('splitme-admin-tema', next ? 'oscuro' : 'claro'); } catch {}
      return next;
    });
  };
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const paymentMethodAudioRef = useRef<HTMLAudioElement | null>(null);
  const [newBatchesCount, setNewBatchesCount] = useState(0);
  // Envíos esperando que cocina comience la preparación: el punto de «Pedidos» queda mientras haya alguno
  const [pendientesCocina, setPendientesCocina] = useState(0);
  const [newBatchesByOrder, setNewBatchesByOrder] = useState<Set<string>>(new Set());
  const notifiedBatchesRef = useRef<Set<string>>(new Set()); // Para evitar notificar el mismo batch dos veces
  
  // Cargar el restaurante que el super admin está administrando (y dejarlo como restaurante global de las pantallas)
  useEffect(() => {
    if (restaurantIdFromPath) writeManagedId(restaurantIdFromPath);
  }, [restaurantIdFromPath]);

  useEffect(() => {
    if (managedId) {
      supabase.from('branches').select('*, chains(name, menu_mode)').eq('id', managedId).single()
        .then(({ data }) => {
          if (data) setGlobalRestaurant(data as unknown as Restaurant);
          setSelectedRestaurant(data || null);
        });
    } else {
      setSelectedRestaurant(null);
    }
  }, [managedId]);

  // Limpiar notificaciones cuando se está en la página de Pedidos
  useEffect(() => {
    if (location.pathname === '/orders') {
      console.log('🧹 Limpiando notificaciones (estamos en /orders)');
      setNewBatchesCount(0);
      setNewBatchesByOrder(new Set());
    }
  }, [location.pathname]);

  useEffect(() => {
    // Cargar sonidos desde Supabase Storage o usar URLs por defecto
    const loadSounds = async () => {
      try {
        // Intentar cargar sonido de cambio de método de pago desde Storage
        const { data: paymentMethodSoundUrl } = supabase.storage
          .from('sounds')
          .getPublicUrl('mixkit-software-interface-back-2575.wav');
        
        if (paymentMethodSoundUrl?.publicUrl) {
          paymentMethodAudioRef.current = new Audio(paymentMethodSoundUrl.publicUrl);
        } else {
          // Fallback a URL por defecto si no existe en Storage
          paymentMethodAudioRef.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2703/2703-preview.mp3');
        }
      } catch (error) {
        console.warn('No se pudo cargar sonido desde Storage, usando URL por defecto:', error);
        paymentMethodAudioRef.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2703/2703-preview.mp3');
      }
      
      // Sonido de pagos recibidos (puedes también subirlo a Storage)
      audioRef.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
    };
    
    loadSounds();
    
    if (restaurant?.id) {
      console.log('🎧 Configurando listeners para restaurante:', restaurant.id);
      // Canal para pagos y métodos de pago
      const paymentChannel = supabase
        .channel(`admin-payment-alerts-${restaurant.id}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'payments',
          filter: `branch_id=eq.${restaurant.id}`
        }, (payload) => {
          const newPayment = payload.new;
          
          // Alerta Sonora
          if (audioRef.current) {
            audioRef.current.currentTime = 0;
            audioRef.current.play().catch(() => {});
          }

          // Alerta Visual (Toast)
          const toastId = Math.random().toString(36).substring(7);
          const newToast: PaymentToast = {
            id: toastId,
            amount: newPayment.amount,
            dinerName: newPayment.payer_name || 'Un comensal'
          };

          setToasts(prev => [...prev, newToast]);
          setTimeout(() => setToasts(prev => prev.filter(t => t.id !== toastId)), 8000);
        })
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'order_guests'
        }, (payload) => {
          // Verificar si cambió el payment_method
          const oldPaymentMethod = payload.old?.payment_method;
          const newPaymentMethod = payload.new?.payment_method;
          
          // Si el payment_method cambió y ahora tiene un valor (no es null)
          if (oldPaymentMethod !== newPaymentMethod && newPaymentMethod) {
            // Reproducir sonido de notificación de cambio de método de pago
            if (paymentMethodAudioRef.current) {
              paymentMethodAudioRef.current.currentTime = 0;
              paymentMethodAudioRef.current.play().catch(() => {});
            }
          }
        });
      
      // Suscribir el canal de pagos
      paymentChannel.subscribe((status) => {
        console.log('📡 Estado del canal de pagos:', status);
      });
      
      // Canal separado para batches
      const batchChannel = supabase
        .channel(`admin-batch-notifications-${restaurant.id}-${Date.now()}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'order_batches'
        }, async (payload) => {
          const newBatch = payload.new;
          const batchId = newBatch.id;
          
          console.log('🔔 Nuevo batch INSERT detectado:', batchId, 'status:', newBatch.status);
          
          // Solo notificar batches que no sean CREADO
          if (newBatch.status === 'CREADO') {
            console.log('⏭️ Batch ignorado (status CREADO)');
            return;
          }
          
          // Verificar si ya notificamos este batch
          if (notifiedBatchesRef.current.has(batchId)) {
            console.log('⏭️ Batch ya notificado anteriormente');
            return;
          }
          
          // Obtener la orden para verificar que pertenece al restaurante
          if (newBatch.order_id) {
            const { data: order, error } = await supabase
              .from('orders')
              .select('branch_id')
              .eq('id', newBatch.order_id)
              .single();
            
            console.log('📋 Orden encontrada:', order?.id, 'branch_id:', order?.branch_id, 'Error:', error);
            
            // Solo notificar si la orden pertenece al restaurante actual
            if (order && order.branch_id === restaurant.id) {
              // Marcar batch como notificado
              notifiedBatchesRef.current.add(batchId);
              
              console.log('✅ Notificando nuevo batch para orden:', newBatch.order_id);
              // Incrementar contador de nuevos batches
              setNewBatchesCount(prev => {
                const newCount = prev + 1;
                console.log('🔴 Contador de batches:', newCount);
                return newCount;
              });
              
              // Agregar order_id al set de órdenes con nuevos batches
              setNewBatchesByOrder(prev => {
                const newSet = new Set(prev);
                newSet.add(newBatch.order_id);
                console.log('📝 Órdenes con nuevos batches:', Array.from(newSet));
                return newSet;
              });
              
              // Reproducir sonido de notificación
              if (audioRef.current) {
                audioRef.current.currentTime = 0;
                audioRef.current.play().catch((err) => console.error('Error reproduciendo sonido:', err));
              }
            } else {
              console.log('❌ Orden no pertenece al restaurante actual. Esperado:', restaurant.id, 'Encontrado:', order?.branch_id);
            }
          } else {
            console.log('⚠️ Batch no tiene order_id');
          }
        })
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'order_batches'
        }, async (payload) => {
          const updatedBatch = payload.new;
          const batchId = updatedBatch.id;
          
          console.log('🔄 Batch UPDATE detectado:', batchId, 'status:', updatedBatch.status);
          
          // Notificar si el batch tiene un status diferente a CREADO
          // Esto captura cuando un batch cambia de CREADO a ENVIADO, PREPARANDO, etc.
          if (updatedBatch.status && updatedBatch.status !== 'CREADO') {
            // Verificar si ya notificamos este batch antes (evitar duplicados)
            if (notifiedBatchesRef.current.has(batchId)) {
              console.log('⏭️ Batch ya notificado anteriormente (UPDATE)');
              return;
            }
            
            console.log('✅ Batch tiene status', updatedBatch.status, '- Verificando orden...');
            
            // Obtener la orden para verificar que pertenece al restaurante
            if (updatedBatch.order_id) {
              const { data: order, error } = await supabase
                .from('orders')
                .select('branch_id')
                .eq('id', updatedBatch.order_id)
                .single();
              
              console.log('📋 Orden encontrada (UPDATE):', order?.id, 'branch_id:', order?.branch_id, 'Error:', error);
              
              // Solo notificar si la orden pertenece al restaurante actual
              if (order && order.branch_id === restaurant.id) {
                // Marcar batch como notificado
                notifiedBatchesRef.current.add(batchId);
                
                console.log('✅ Notificando batch actualizado para orden:', updatedBatch.order_id);
                // Incrementar contador de nuevos batches
                setNewBatchesCount(prev => {
                  const newCount = prev + 1;
                  console.log('🔴 Contador de batches (UPDATE):', newCount);
                  return newCount;
                });
                
                // Agregar order_id al set de órdenes con nuevos batches
                setNewBatchesByOrder(prev => {
                  const newSet = new Set(prev);
                  newSet.add(updatedBatch.order_id);
                  console.log('📝 Órdenes con nuevos batches (UPDATE):', Array.from(newSet));
                  return newSet;
                });
                
                // Reproducir sonido de notificación
                if (audioRef.current) {
                  audioRef.current.currentTime = 0;
                  audioRef.current.play().catch((err) => console.error('Error reproduciendo sonido:', err));
                }
              } else {
                console.log('❌ Orden no pertenece al restaurante actual (UPDATE). Esperado:', restaurant.id, 'Encontrado:', order?.branch_id);
              }
            } else {
              console.log('⚠️ Batch UPDATE no tiene order_id');
            }
          } else {
            console.log('⏭️ Batch UPDATE ignorado - status es CREADO o no tiene status');
          }
        })
        .subscribe((status) => {
          console.log('📡 Estado del canal de batches:', status);
          if (status === 'SUBSCRIBED') {
            console.log('✅ Canal de batches suscrito correctamente');
          } else if (status === 'CHANNEL_ERROR') {
            console.error('❌ Error en el canal de batches');
          }
        });

      return () => {
        console.log('🔌 Desconectando canales');
        supabase.removeChannel(batchChannel);
        supabase.removeChannel(paymentChannel);
      };
    } else {
      console.log('⚠️ No hay restaurante configurado, no se configuran listeners');
    }
  }, [restaurant?.id]); // Solo ejecutar cuando cambia el ID del restaurante, no el objeto completo

  useEffect(() => {
    const rid = restaurant?.id;
    if (!rid) { setPendientesCocina(0); return; }
    const cargar = async () => {
      const { count } = await (supabase as any)
        .from('order_batches')
        .select('id, orders!inner(branch_id, status)', { count: 'exact', head: true })
        .eq('status', 'ENVIADO')
        .eq('orders.branch_id', rid)
        .in('orders.status', ['ABIERTO', 'SOLICITADO']);
      setPendientesCocina(count ?? 0);
    };
    cargar();
    const ch = supabase.channel('sidebar-pendientes-' + rid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_batches' }, () => cargar())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `branch_id=eq.${rid}` }, () => cargar())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [restaurant?.id]);

  // Enlaces de administración de un restaurante (los mismos para su admin y para el super admin que lo administra)
  const grupoNav = (titulo: string) => (
    <div className="px-4 pt-5 pb-1 text-xs text-gray-400 truncate">{titulo}</div>
  );
  const restaurantNav = (close?: () => void) => (
    <>
      <SidebarLink to="/" icon={LayoutDashboard} label="Dashboard" onMobileClick={close} />

      {grupoNav('Salón')}
      <SidebarLink
        to="/orders"
        icon={ShoppingBag}
        label="Pedidos"
        badgeCount={newBatchesCount > 0 ? newBatchesCount : pendientesCocina > 0 ? pendientesCocina : undefined}
        onNavigate={() => {
          // Limpiar notificaciones cuando se navega a Pedidos
          if (location.pathname !== '/orders') clearNewBatches();
        }}
        onMobileClick={close}
      />
      <SidebarLink to="/tables" icon={Grid} label="Mesas" onMobileClick={close} />
      <SidebarLink to="/waiters" icon={Users} label="Meseros" onMobileClick={close} />

      {grupoNav('Productos')}
      {!menuCentral && <SidebarLink to="/create" icon={PlusCircle} label="Añadir producto" onMobileClick={close} />}
      {!menuCentral && <SidebarLink to="/menu-structure" icon={FolderTree} label="Estructura del menú" onMobileClick={close} />}
      <SidebarLink to="/menu" icon={List} label="Productos" onMobileClick={close} />
      <SidebarLink to="/banners" icon={Image} label="Banners" onMobileClick={close} />
      <SidebarLink to="/promotions" icon={Percent} label="Promociones" onMobileClick={close} />

      {grupoNav('Estadísticas')}
      <SidebarLink to="/feedback" icon={BarChart3} label="Calidad" onMobileClick={close} />
      <SidebarLink to="/ai-analysis" icon={BrainCircuit} label="Análisis AI" onMobileClick={close} />

      <div className="mt-5 pt-3 border-t border-gray-100">
        <SidebarLink to="/settings" icon={Settings} label="Configuración" onMobileClick={close} />
      </div>
    </>
  );

  const menuCentral = !!restaurant?.chains?.menu_mode && restaurant.chains.menu_mode !== 'per_local';

  const chainNav = (close?: () => void) => (
    <>
      {!isChainAdmin && globalNav(close)}
      <div className="mt-4 rounded-2xl border border-gray-100 p-2" role="group" aria-label={`Restaurante ${chainInfo?.name || ''}`}>
      <div className="flex items-center gap-3 px-2 py-3 mb-1 border-b border-gray-100">
        <div className="w-10 h-10 shrink-0 rounded-xl overflow-hidden bg-gray-50 border border-gray-100 flex items-center justify-center">
          {chainInfo?.logo_url ? <img src={chainInfo.logo_url} alt="" className="w-full h-full object-cover" /> : <Store size={18} className="text-gray-400" />}
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-gray-400 leading-tight">Restaurante</p>
          <p className="font-medium text-gray-900 truncate leading-tight">{chainInfo?.name || 'Cargando...'}</p>
        </div>
      </div>
      <SidebarLink to={`/super-admin/chain/${chainIdFromPath}`} icon={LayoutDashboard} label="Resumen" onMobileClick={close} />
      <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/analysis`} icon={BrainCircuit} label="Análisis" onMobileClick={close} />
      <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/locals`} icon={Store} label="Locales" onMobileClick={close} />
      {canManageUsers && <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/users`} icon={Users} label="Usuarios" onMobileClick={close} />}
      <div className="my-3 mx-2 border-t border-gray-100" role="separator" />
      <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/banners`} icon={Image} label="Banners" onMobileClick={close} />
      <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/promotions`} icon={Percent} label="Promociones" onMobileClick={close} />
      <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/account`} icon={Settings} label="Mi cuenta" onMobileClick={close} />
      {chainInfo && chainInfo.menu_mode !== 'per_local' && (
        <>
          <div className="px-4 pt-4 pb-1 text-[10px] font-black text-gray-300 uppercase tracking-widest">Menú central</div>
          <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/menu`} icon={List} label="Productos" onMobileClick={close} />
          <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/create`} icon={PlusCircle} label="Añadir" onMobileClick={close} />
          <SidebarLink to={`/super-admin/chain/${chainIdFromPath}/menu-structure`} icon={FolderTree} label="Estructura menú" onMobileClick={close} />
        </>
      )}
      </div>
    </>
  );

  // Navegación del super admin en la plataforma (fuera de un restaurante)
  const globalNav = (close?: () => void) => {
    const dentroDeRestaurante = !!chainIdFromPath || !!managedId;
    return (
      <div className="rounded-2xl border border-gray-100 p-2" role="group" aria-label="Admin Gustati">
        <div className="px-3 py-3 mb-1 border-b border-gray-100">
          <p className="font-bold text-lg text-gray-900 leading-tight">Admin Gustati</p>
        </div>
        <SidebarLink to="/super-admin" icon={BarChart3} label="Resultados" onMobileClick={close} />
        <SidebarLink to="/super-admin/restaurants" icon={Store} label="Restaurantes" active={dentroDeRestaurante || undefined} onMobileClick={close} />
        <SidebarLink to="/super-admin/analysis" icon={BrainCircuit} label="Análisis" onMobileClick={close} />
        <SidebarLink to="/super-admin/settings" icon={Settings} label="Configuración" onMobileClick={close} />
      </div>
    );
  };

  const renderNav = (close?: () => void) =>
    isSuper && !isChainAdmin && !managedId && !chainIdFromPath ? globalNav(close) :
    isSuper && chainIdFromPath && !managedId ? chainNav(close) : isSuper ? (
      <>
        {!isChainAdmin && globalNav(close)}
        {managedId && (
          <>
            <div className="px-4 py-2 mt-4 text-xs font-black text-gray-400 uppercase tracking-widest truncate">
              {selectedRestaurant?.name || 'Cargando...'}
            </div>
            {selectedRestaurant?.chain_id && (
              <SidebarLink to={`/super-admin/chain/${selectedRestaurant.chain_id}/locals`} icon={Globe} label={`Locales de ${selectedRestaurant.chains?.name || 'restaurante'}`} onMobileClick={close} />
            )}
            <SidebarLink to={`/super-admin/restaurant/${managedId}`} icon={Store} label="Datos del local" onMobileClick={close} />
            {!isChainAdmin && <SidebarLink to={`/super-admin/restaurant/${managedId}/users`} icon={Users} label="Usuarios" onMobileClick={close} />}
            {restaurantNav(close)}
          </>
        )}
      </>
    ) : (
      restaurantNav(close)
    );

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  const clearNewBatches = () => {
    setNewBatchesCount(0);
    setNewBatchesByOrder(new Set());
    notifiedBatchesRef.current.clear(); // Limpiar también el ref de batches notificados
  };

  const clearNewBatchForOrder = (orderId: string) => {
    setNewBatchesByOrder(prev => {
      const newSet = new Set(prev);
      newSet.delete(orderId);
      return newSet;
    });
    setNewBatchesCount(prev => Math.max(0, prev - 1));
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut({ scope: 'local' });
      // Limpiar localStorage de Supabase (signOut a veces no lo hace en localhost)
      Object.keys(localStorage).forEach(key => {
        if (key.startsWith('sb-')) localStorage.removeItem(key);
      });
      window.location.href = '/admin/login';
    } catch (error) {
      console.error("Error signing out:", error);
      Object.keys(localStorage).forEach(key => {
        if (key.startsWith('sb-')) localStorage.removeItem(key);
      });
      window.location.href = '/admin/login';
    }
  };

  return (
    <div className={`gskin flex flex-col h-[100dvh] overflow-hidden bg-gray-50 relative ${oscuro ? 'tema-oscuro' : ''}`}>
      <div className="fixed top-6 right-6 z-[100] flex flex-col gap-3 pointer-events-none">
        {toasts.map(toast => (
          <div 
            key={toast.id}
            className="pointer-events-auto bg-white border-2 border-emerald-100 shadow-2xl rounded-[1.8rem] p-5 flex items-center gap-4 min-w-[340px] animate-in slide-in-from-right-8 duration-500"
          >
            <div className="w-14 h-14 bg-emerald-500 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-emerald-100 shrink-0">
              <DollarSign size={28} />
            </div>
            <div className="flex-1">
              <p className="text-[10px] font-black uppercase text-emerald-600 tracking-widest mb-1">¡Pago Recibido!</p>
              <p className="text-sm font-bold text-gray-900 leading-tight">
                {toast.dinerName} ha pagado <span className="text-emerald-600 font-black text-base">${Number(toast.amount).toLocaleString('es-CL')}</span>
              </p>
            </div>
            <button 
              onClick={() => removeToast(toast.id)}
              className="p-2 hover:bg-gray-100 rounded-xl text-gray-300 hover:text-gray-900 transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        ))}
      </div>

      {/* Overlay para cerrar el menú móvil */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-50 md:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Menú móvil */}
      <aside 
        className={`fixed top-0 left-0 h-full w-64 bg-white border-r border-gray-100 z-50 transform transition-transform duration-300 ease-in-out md:hidden flex flex-col p-6 ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between mb-10">
          <div className="flex items-center justify-center space-x-3 min-w-0 flex-1">
            {restaurant?.logo_url ? (
              <div className="w-[100px] h-[100px] rounded-full overflow-hidden bg-gray-100 shrink-0 flex items-center justify-center border border-gray-100">
                <img src={restaurant.logo_url} alt={restaurant.name} className="w-full h-full object-cover" />
              </div>
            ) : (
              <img src={logoIso} alt="Gustati.app" className="w-[60px] h-[60px] shrink-0" />
            )}
          </div>
          <button
            onClick={() => setIsMobileMenuOpen(false)}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label="Cerrar menú"
          >
            <X size={24} className="text-gray-700" />
          </button>
        </div>
        <nav className="space-y-2 flex-1">
          {renderNav(() => setIsMobileMenuOpen(false))}
        </nav>
        <button 
          onClick={() => {
            handleLogout();
            setIsMobileMenuOpen(false);
          }} 
          className="flex items-center space-x-3 text-rose-600 hover:bg-rose-50 rounded-xl transition-colors p-4 mt-auto"
        >
          <LogOut size={20} />
          <span className="font-medium text-sm">Salir</span>
        </button>
      </aside>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <aside className="w-64 shrink-0 bg-white border-r border-gray-100 hidden md:flex flex-col p-6 overflow-y-auto">
          <div className="flex items-center justify-center space-x-3 mb-10 min-w-0">
            {restaurant?.logo_url ? (
              <div className="w-[100px] h-[100px] rounded-full overflow-hidden bg-gray-100 shrink-0 flex items-center justify-center border border-gray-100">
                <img src={restaurant.logo_url} alt={restaurant.name} className="w-full h-full object-cover" />
              </div>
            ) : (
              <img src={logoIso} alt="Gustati.app" className="w-[60px] h-[60px] shrink-0" />
            )}
          </div>
          <nav className="space-y-2 flex-1">
          {renderNav()}
        </nav>
          <button onClick={handleLogout} className="flex items-center space-x-3 text-rose-600 hover:bg-rose-50 rounded-xl transition-colors p-4 mt-auto">
            <LogOut size={20} />
            <span className="font-medium text-sm">Salir</span>
          </button>
        </aside>

        <main className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
          <header className="relative shrink-0 bg-white border-b border-gray-100 px-4 md:px-8 py-4 z-40 flex items-center justify-between">
            <div className="flex items-center gap-3 md:gap-2">
              <button
                onClick={() => setIsMobileMenuOpen(true)}
                className="md:hidden p-2 hover:bg-gray-100 rounded-lg transition-colors"
                aria-label="Abrir menú"
              >
                <Menu size={24} className="text-gray-700" />
              </button>
              {profile?.role === 'branch_admin' && branchOptions.length > 1 && (
                <select
                  value={restaurant?.id || ''}
                  onChange={e => { try { localStorage.setItem(BRANCH_KEY, e.target.value); } catch { /* sin storage */ } window.location.reload(); }}
                  className="bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-full text-xs font-bold border border-indigo-100 outline-none"
                  aria-label="Local activo"
                >
                  {branchOptions.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              )}
              {restaurant && profile?.role !== 'branch_admin' && (restaurant.chain_id ? (
                <nav aria-label="Ubicación" className="flex items-center gap-1.5 min-w-0">
                  {isSuper && !isChainAdmin
                    ? <ChainSwitcher current={{ id: restaurant.chain_id, name: restaurant.chains?.name || 'Restaurante' }} />
                    : <span className="bg-indigo-50 text-indigo-700 px-3 py-1 rounded-full text-xs font-bold border border-indigo-100">{restaurant.chains?.name || 'Restaurante'}</span>}
                  <ChevronRight size={14} className="text-gray-300 shrink-0" aria-hidden />
                  <BranchSwitcher chainId={restaurant.chain_id} current={{ id: restaurant.id, name: restaurant.name }} />
                </nav>
              ) : <span className="bg-indigo-50 text-indigo-700 px-3 py-1 rounded-full text-xs font-bold border border-indigo-100">{restaurant.name}</span>)}
              {!restaurant && chainInfo && (isSuper && !isChainAdmin
                ? <ChainSwitcher current={chainInfo} />
                : <span className="bg-indigo-50 text-indigo-700 px-3 py-1 rounded-full text-xs font-bold border border-indigo-100">{chainInfo.name}</span>)}
              {!restaurant && !chainInfo && profile?.role === 'super_admin' && <span className="bg-gray-100 text-gray-600 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border border-gray-200">Panel Central</span>}
            </div>
            {/* En el panel del restaurante el protagonista es su marca: Gustati va en el pie */}
            {profile?.role !== 'branch_admin' && (
              <img
                src={oscuro ? logoOscuro : logoClaro}
                alt="Gustati.app — Pide, comparte y disfruta"
                className="hidden lg:block absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-11 w-auto pointer-events-none select-none"
              />
            )}
            <div className="flex items-center gap-3">
              <button
                onClick={alternarTema}
                className="p-2 hover:bg-gray-100 rounded-lg transition-colors text-gray-500"
                aria-label={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                title={oscuro ? 'Modo claro' : 'Modo oscuro'}
              >
                {oscuro ? <Sun size={20} /> : <Moon size={20} />}
              </button>
              <div className="text-right hidden sm:block">
                <p className="text-xs font-bold text-gray-800">{profile?.full_name}</p>
                <p className="text-[10px] text-gray-400 uppercase font-black">{profile?.role}</p>
              </div>
              <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${profile?.id}`} className="w-8 h-8 rounded-full border-2 border-indigo-100" />
            </div>
          </header>
          <NewBatchesContext.Provider value={{ newBatchesByOrder, clearNewBatches, clearNewBatchForOrder }}>
            <div
              id="admin-scroll"
              className="flex-1 min-h-0 overflow-y-auto p-8"
              onClickCapture={isViewer ? bloquearEscritura : undefined}
              onSubmitCapture={isViewer ? (e => { e.preventDefault(); e.stopPropagation(); avisoSoloLectura(); }) : undefined}
            >
              {isViewer && (
                <div className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm font-bold text-amber-800">
                  <Eye size={18} /> Perfil de solo lectura: puedes ver la información, pero no crear, editar ni borrar.
                </div>
              )}
              {isRestaurantRoute ? (
                managedId ? (
                  selectedRestaurant?.id === managedId ? children : (
                    <div className="flex items-center justify-center py-24"><Loader2 className="text-indigo-600 animate-spin" size={32} /></div>
                  )
                ) : <Navigate to="/super-admin" replace />
              ) : (isChainMenuRoute && chainInfo?.id !== chainIdFromPath ? (
                <div className="flex items-center justify-center py-24"><Loader2 className="text-indigo-600 animate-spin" size={32} /></div>
              ) : children)}
            </div>
          </NewBatchesContext.Provider>
        </main>
      </div>

      {profile?.role === 'branch_admin' ? (
        <footer className="py-3 px-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-gray-500 border-t border-gray-100 bg-white">
          <img src={oscuro ? logoHorizOscuro : logoHorizClaro} alt="Gustati.app" className="h-6 w-auto select-none" />
          <span>Pide, comparte y disfruta</span>
          <span className="text-gray-300">v{import.meta.env.VITE_APP_VERSION ?? '1.0.0'}</span>
        </footer>
      ) : (
        <footer className="py-3 text-center text-xs text-gray-400 border-t border-gray-100 bg-white">
          Powered by Gustati.app <span className="text-gray-300 ml-1">· v{import.meta.env.VITE_APP_VERSION ?? '1.0.0'}</span>
        </footer>
      )}
    </div>
  );
};

// Hook para usar el contexto de nuevos batches
export const useNewBatches = () => useContext(NewBatchesContext);

// Pantallas que reciben el restaurante por prop: para el super admin se lee el restaurante que está administrando
// en el momento de dibujar (el Layout ya lo cargó), no cuando se arma el árbol de rutas.
const ChainAnalysisPage: React.FC = () => {
  const { chainId } = useParams<{ chainId: string }>();
  return <BusinessAnalysis scope="restaurante" chainId={chainId} />;
};
const ManagedMenuStructurePage: React.FC = () => <MenuStructurePage restaurant={CURRENT_RESTAURANT} />;
const ManagedSettingsPage: React.FC = () => <SettingsPage restaurant={CURRENT_RESTAURANT} />;

// Selector de restaurante para el super admin: cambia de cadena sin volver al Panel global
const ChainSwitcher: React.FC<{ current: { id: string; name: string; logo_url?: string | null } }> = ({ current }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [chains, setChains] = useState<{ id: string; name: string; logo_url: string | null }[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!open || chains.length) return;
    supabase.from('chains').select('id, name, logo_url').order('name').then(({ data }: any) => setChains(data || []));
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const cerrar = () => setOpen(false);
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(); };
    document.addEventListener('click', cerrar);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('click', cerrar); document.removeEventListener('keydown', tecla); };
  }, [open]);
  const lista = chains.filter(c => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="relative" onClick={e => e.stopPropagation()}>
      <button
        type="button" onClick={() => { setOpen(o => !o); setQ(''); }} aria-haspopup="listbox" aria-expanded={open}
        className="bg-indigo-50 text-indigo-700 pl-3 pr-2 py-1 rounded-full text-xs font-bold border border-indigo-100 flex items-center gap-1.5 hover:bg-indigo-100 transition-colors"
      >
        <span className="truncate max-w-[160px]">{current.name}</span><ChevronDown size={14} />
      </button>
      {open && (
        <div className="absolute left-0 mt-2 w-72 bg-white border border-gray-100 rounded-xl shadow-xl z-50 overflow-hidden">
          <div className="p-2 border-b border-gray-100">
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar restaurante" className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-100 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <ul role="listbox" className="max-h-72 overflow-y-auto py-1">
            {lista.map(c => (
              <li key={c.id}>
                <button
                  type="button" role="option" aria-selected={c.id === current.id}
                  onClick={() => { setOpen(false); if (c.id !== current.id) navigate(`/super-admin/chain/${c.id}`); }}
                  className={`w-full text-left px-3 py-2 text-sm flex items-center gap-3 hover:bg-gray-50 ${c.id === current.id ? 'text-indigo-700 font-medium' : 'text-gray-800'}`}
                >
                  <span className="w-7 h-7 rounded-lg overflow-hidden bg-gray-50 border border-gray-100 flex items-center justify-center shrink-0">
                    {c.logo_url ? <img src={c.logo_url} alt="" className="w-full h-full object-cover" /> : <Store size={14} className="text-gray-400" />}
                  </span>
                  <span className="truncate flex-1">{c.name}</span>
                  {c.id === current.id && <Check size={16} />}
                </button>
              </li>
            ))}
            {lista.length === 0 && <li className="px-3 py-3 text-sm text-gray-400">{chains.length ? 'Sin resultados' : 'Cargando...'}</li>}
          </ul>
        </div>
      )}
    </div>
  );
};

// Selector de local dentro de la cadena actual (segundo tramo del breadcrumb)
const BranchSwitcher: React.FC<{ chainId: string; current: { id: string; name: string; logo_url?: string | null } }> = ({ chainId, current }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [branches, setBranches] = useState<{ id: string; name: string; logo_url: string | null }[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!open) return;
    supabase.from('branches').select('id, name, logo_url').eq('chain_id', chainId).order('name').then(({ data }: any) => setBranches(data || []));
  }, [open, chainId]);
  useEffect(() => {
    if (!open) return;
    const cerrar = () => setOpen(false);
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(); };
    document.addEventListener('click', cerrar);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('click', cerrar); document.removeEventListener('keydown', tecla); };
  }, [open]);
  const lista = branches.filter(b => b.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="relative" onClick={e => e.stopPropagation()}>
      <button
        type="button" onClick={() => { setOpen(o => !o); setQ(''); }} aria-haspopup="listbox" aria-expanded={open} aria-label="Cambiar de local"
        className="bg-indigo-50 text-indigo-700 pl-3 pr-2 py-1 rounded-full text-xs font-bold border border-indigo-100 flex items-center gap-1.5 hover:bg-indigo-100 transition-colors"
      >
        <Store size={13} /><span className="truncate max-w-[160px]">{current.name}</span><ChevronDown size={14} />
      </button>
      {open && (
        <div className="absolute left-0 mt-2 w-72 bg-white border border-gray-100 rounded-xl shadow-xl z-50 overflow-hidden">
          <div className="p-2 border-b border-gray-100">
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar local" className="w-full px-3 py-2 text-sm bg-gray-50 border border-gray-100 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <ul role="listbox" className="max-h-72 overflow-y-auto py-1">
            {lista.map(b => (
              <li key={b.id}>
                <button
                  type="button" role="option" aria-selected={b.id === current.id}
                  onClick={() => { setOpen(false); if (b.id !== current.id) navigate(`/super-admin/restaurant/${b.id}`); }}
                  className={`w-full text-left px-3 py-2 text-sm flex items-center gap-3 hover:bg-gray-50 ${b.id === current.id ? 'text-indigo-700 font-medium' : 'text-gray-800'}`}
                >
                  <span className="w-7 h-7 rounded-lg overflow-hidden bg-gray-50 border border-gray-100 flex items-center justify-center shrink-0">
                    {b.logo_url ? <img src={b.logo_url} alt="" className="w-full h-full object-cover" /> : <Store size={14} className="text-gray-400" />}
                  </span>
                  <span className="truncate flex-1">{b.name}</span>
                  {b.id === current.id && <Check size={16} />}
                </button>
              </li>
            ))}
            {lista.length === 0 && <li className="px-3 py-3 text-sm text-gray-400">{branches.length ? 'Sin resultados' : 'Cargando...'}</li>}
          </ul>
        </div>
      )}
    </div>
  );
};

const App: React.FC = () => {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [branchOptions, setBranchOptions] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setProfile(null);
        setRestaurant(null);
      } else if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        if (session) loadUserData(session.user.id);
      }
    });

    checkSession();
    return () => subscription.unsubscribe();
  }, []);

  const checkSession = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) await loadUserData(session.user.id);
      else setLoading(false);
    } catch (e) { setLoading(false); }
  };

  const loadUserData = async (userId: string) => {
    try {
      const { data: p } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (p) {
        let activo: string | null = p.branch_id;
        let ids: string[] = p.branch_id ? [p.branch_id] : [];
        // Un administrador de local puede tener varios locales: se elige el activo y se recuerda
        if (p.role === 'branch_admin' && p.branch_id) {
          const { data: pbs } = await (supabase as any).from('profile_branches').select('branch_id').eq('user_id', userId);
          ids = Array.from(new Set([p.branch_id, ...((pbs || []).map((r: any) => r.branch_id as string))]));
          let guardado: string | null = null;
          try { guardado = localStorage.getItem(BRANCH_KEY); } catch { /* sin storage */ }
          activo = guardado && ids.includes(guardado) ? guardado : p.branch_id;
          if (ids.length > 1) {
            const { data: bs } = await supabase.from('branches').select('id, name').in('id', ids).order('name');
            setBranchOptions((bs || []) as { id: string; name: string }[]);
          } else setBranchOptions([]);
        }
        setProfile({ ...p, branch_ids: ids } as Profile);
        if (activo) {
          const { data: r } = await supabase.from('branches').select('*, chains(name, menu_mode)').eq('id', activo).maybeSingle();
          if (r) { setRestaurant(r); setGlobalRestaurant(r); }
        }
      }
    } finally { setLoading(false); }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center gap-8">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="text-indigo-600 animate-spin" size={48} />
          <p className="text-gray-500 font-black uppercase tracking-[0.3em] text-[10px]">Cargando Sistema</p>
        </div>
      </div>
    );
  }

  return (
    <BrowserRouter basename="/admin">
      <Routes>
        <Route path="/login" element={!profile ? <LoginPage /> : <Navigate to="/" />} />
        <Route path="/*" element={
          profile ? (
            <Layout profile={profile} restaurant={restaurant} branchOptions={branchOptions}>
              <Routes>
                {profile.role === 'super_admin' || isChainLevel(profile) ? (
                  <>
                    <Route path="/super-admin" element={profile.role === 'super_admin' ? <SuperAdminPage view="resultados" /> : <Navigate to={`/super-admin/chain/${profile.chain_id}`} />} />
                    <Route path="/super-admin/analysis" element={profile.role === 'super_admin' ? <BusinessAnalysis scope="plataforma" /> : <Navigate to={`/super-admin/chain/${profile.chain_id}/analysis`} />} />
                    <Route path="/super-admin/restaurants" element={profile.role === 'super_admin' ? <SuperAdminPage view="restaurantes" /> : <Navigate to={`/super-admin/chain/${profile.chain_id}`} />} />
                    <Route path="/super-admin/settings" element={profile.role === 'super_admin' ? <SuperAdminPage view="configuracion" /> : <Navigate to={`/super-admin/chain/${profile.chain_id}`} />} />
                    <Route path="/super-admin/chain/:chainId/locals" element={<ChainDetailsPage view="locales" isSuper={profile.role === 'super_admin'} canEditLocals={profile.role === 'super_admin' || profile.role === 'chain_admin'} canManageUsers={profile.role === 'super_admin' || profile.role === 'chain_admin'} />} />
                    <Route path="/super-admin/chain/:chainId" element={<ChainDetailsPage isSuper={profile.role === 'super_admin'} canEditLocals={profile.role === 'super_admin' || profile.role === 'chain_admin'} canManageUsers={profile.role === 'super_admin' || profile.role === 'chain_admin'} />} />
                    {(profile.role === 'super_admin' || profile.role === 'chain_admin') && <Route path="/super-admin/chain/:chainId/users" element={<ChainUsersPage isSuper={profile.role === 'super_admin'} />} />}
                    <Route path="/super-admin/chain/:chainId/analysis" element={<ChainAnalysisPage />} />
                    {(profile.role === 'super_admin' || profile.role === 'chain_admin') && <Route path="/super-admin/chain/:chainId/account" element={<MiCuentaPage isSuper={profile.role === 'super_admin'} />} />}
                    <Route path="/super-admin/chain/:chainId/menu" element={<MenuListPage />} />
                    <Route path="/super-admin/chain/:chainId/create" element={<CreateItemPage />} />
                    <Route path="/super-admin/chain/:chainId/edit/:id" element={<CreateItemPage />} />
                    <Route path="/super-admin/chain/:chainId/menu-structure" element={<ManagedMenuStructurePage />} />
                    <Route path="/super-admin/chain/:chainId/banners" element={<BannersPage />} />
                    <Route path="/super-admin/chain/:chainId/promotions" element={<PromotionsPage />} />
                    <Route path="/super-admin/restaurant/:id" element={<RestaurantDetailsPage isSuper={profile.role === 'super_admin'} />} />
                    <Route path="/super-admin/restaurant/:id/users" element={<RestaurantUsersPage />} />
                    {/* Pantallas de administración del restaurante que el super admin está administrando */}
                    <Route path="/" element={<DashboardPage />} />
                    <Route path="/orders" element={<OrdersPage />} />
                    <Route path="/create" element={<CreateItemPage />} />
                    <Route path="/edit/:id" element={<CreateItemPage />} />
                    <Route path="/menu" element={<MenuListPage />} />
                    <Route path="/banners" element={<BannersPage />} />
                    <Route path="/promotions" element={<PromotionsPage />} />
                    <Route path="/tables" element={<TablesPage />} />
                    <Route path="/waiters" element={<WaitersPage />} />
                    <Route path="/feedback" element={<FeedbackPage />} />
                    <Route path="/ai-analysis" element={<AiAnalysisPage />} />
                    <Route path="/menu-structure" element={<ManagedMenuStructurePage />} />
                    <Route path="/settings" element={<ManagedSettingsPage />} />
                    <Route path="*" element={<Navigate to={profile.role === 'super_admin' ? '/super-admin' : `/super-admin/chain/${profile.chain_id}`} />} />
                  </>
                ) : (
                  <>
                    <Route path="/" element={<DashboardPage />} />
                    <Route path="/orders" element={<OrdersPage />} />
                    <Route path="/create" element={<CreateItemPage />} />
                    <Route path="/edit/:id" element={<CreateItemPage />} />
                    <Route path="/menu" element={<MenuListPage />} />
                    <Route path="/banners" element={<BannersPage />} />
                    <Route path="/promotions" element={<PromotionsPage />} />
                    <Route path="/tables" element={<TablesPage />} />
                    <Route path="/waiters" element={<WaitersPage />} />
                    <Route path="/feedback" element={<FeedbackPage />} />
                    <Route path="/ai-analysis" element={<AiAnalysisPage />} />
                    <Route path="/menu-structure" element={<MenuStructurePage restaurant={restaurant} />} />
                    <Route path="/settings" element={<SettingsPage restaurant={restaurant} />} />
                    <Route path="*" element={<Navigate to="/" />} />
                  </>
                )}
              </Routes>
            </Layout>
          ) : <Navigate to="/login" />
        } />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
