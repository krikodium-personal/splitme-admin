
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabase';
import { Plus, Search, AlertTriangle, ArrowUpRight, ChevronDown, Check } from 'lucide-react';
import { Chain, MENU_MODES } from '../types';
import NewRestaurantModal from '../components/NewRestaurantModal';
import PlatformFeePanel from '../components/PlatformFeePanel';
import PlatformAccountPanel from '../components/PlatformAccountPanel';
import { resolveFeeTier, formatArs, formatFeePercent, PlatformFeeTier } from '../lib/platformFee';
import './dashboard.css';

const SuperAdminPage: React.FC<{ view?: 'resultados' | 'restaurantes' | 'configuracion' }> = ({ view = 'resultados' }) => {
  const navigate = useNavigate();
  const [restaurants, setRestaurants] = useState<(Chain & { locales: { id: string }[] })[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<'mes' | 'anio'>('mes');
  // Plan de cada restaurante (chain_accounts) y menú de cambio rápido
  const [planes, setPlanes] = useState<{ id: string; name: string; active: boolean }[]>([]);
  const [planDe, setPlanDe] = useState<Record<string, string | null>>({});
  const [menuPlan, setMenuPlan] = useState<string | null>(null);
  const [guardandoPlan, setGuardandoPlan] = useState<string | null>(null);
  const [negocio, setNegocio] = useState<{ cargado: boolean; error?: string; cargos: { chainId: string; mes: string; monto: number }[]; tiers: PlatformFeeTier[] }>({ cargado: false, cargos: [], tiers: [] });

  useEffect(() => {
    fetchRestaurants();
    if (view === 'resultados') cargarNegocio();
  }, [view]);

  // Cobros pagados del año en curso (todos los locales) + tramos de comisión vigentes
  const cargarNegocio = async () => {
    try {
      const desde = new Date(new Date().getFullYear(), 0, 1).toISOString();
      const [{ data: bs, error: bErr }, { data: ts, error: tErr }] = await Promise.all([
        supabase.from('branches').select('id, chain_id'),
        supabase.from('platform_fee_tiers').select('*'),
      ]);
      if (bErr) throw bErr;
      if (tErr) throw tErr;
      const chainDe: Record<string, string> = {};
      (bs || []).forEach((b: any) => { if (b.chain_id) chainDe[b.id] = b.chain_id; });
      const cargos: { chainId: string; mes: string; monto: number }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error: cErr } = await supabase
          .from('order_guest_charges')
          .select('amount, paid_at, orders!inner(branch_id)')
          .eq('status', 'paid')
          .gte('paid_at', desde)
          .order('paid_at')
          .range(from, from + 999);
        if (cErr) throw cErr;
        (data || []).forEach((c: any) => {
          const chainId = chainDe[c.orders?.branch_id];
          if (!chainId || !c.paid_at) return;
          const d = new Date(c.paid_at);
          cargos.push({ chainId, mes: `${d.getFullYear()}-${d.getMonth()}`, monto: Number(c.amount || 0) });
        });
        if (!data || data.length < 1000) break;
      }
      setNegocio({ cargado: true, cargos, tiers: (ts || []) as any });
    } catch (err: any) {
      setNegocio({ cargado: true, cargos: [], tiers: [], error: err?.message || 'No se pudieron cargar los números del negocio.' });
    }
  };

  // Por restaurante y por mes: la comisión es plana según el volumen de ESE mes (tramo propio o global)
  const resumenNegocio = (() => {
    const ahora = new Date();
    const mesActual = `${ahora.getFullYear()}-${ahora.getMonth()}`;
    const globales = negocio.tiers.filter(t => !t.chain_id);
    const porCadena: Record<string, PlatformFeeTier[]> = {};
    negocio.tiers.forEach(t => { if (t.chain_id) (porCadena[t.chain_id] ||= []).push(t); });
    const grupos: Record<string, { chainId: string; mes: string; tx: number; ventas: number }> = {};
    negocio.cargos.forEach(c => {
      if (periodo === 'mes' && c.mes !== mesActual) return;
      const k = `${c.chainId}|${c.mes}`;
      (grupos[k] ||= { chainId: c.chainId, mes: c.mes, tx: 0, ventas: 0 });
      grupos[k].tx += 1;
      grupos[k].ventas += c.monto;
    });
    const filas: Record<string, { tx: number; ventas: number; comision: number }> = {};
    Object.values(grupos).forEach(g => {
      const tier = resolveFeeTier(porCadena[g.chainId]?.length ? porCadena[g.chainId] : globales, g.tx, g.ventas);
      const f = (filas[g.chainId] ||= { tx: 0, ventas: 0, comision: 0 });
      f.tx += g.tx; f.ventas += g.ventas; f.comision += g.ventas * ((tier?.fee_bps || 0) / 10000);
    });
    // Tramo vigente de cada cadena: según el volumen del mes en curso (tramo propio si tiene acuerdo, si no el global)
    const actual: Record<string, { tx: number; ventas: number }> = {};
    negocio.cargos.forEach(c => { if (c.mes !== mesActual) return; const a = (actual[c.chainId] ||= { tx: 0, ventas: 0 }); a.tx += 1; a.ventas += c.monto; });
    const tramos: Record<string, { tier: PlatformFeeTier | null; propio: boolean }> = {};
    restaurants.forEach(r => {
      const propio = !!porCadena[r.id]?.length;
      const a = actual[r.id] || { tx: 0, ventas: 0 };
      tramos[r.id] = { tier: resolveFeeTier(propio ? porCadena[r.id] : globales, a.tx, a.ventas), propio };
    });
    const tot = Object.values(filas).reduce((a, f) => ({ tx: a.tx + f.tx, ventas: a.ventas + f.ventas, comision: a.comision + f.comision }), { tx: 0, ventas: 0, comision: 0 });
    return { filas, tot, tramos };
  })();

  const fetchRestaurants = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('chains')
        .select('id, name, logo_url, menu_mode, locales:branches(id)')
        .order('name');
      
      if (fetchError) throw fetchError;
      if (data) setRestaurants(data as any);
      const db = supabase as any;
      const [pl, ca] = await Promise.all([
        db.from('plans').select('id, name, active').order('sort_order').order('name'),
        db.from('chain_accounts').select('chain_id, plan_id'),
      ]);
      setPlanes(pl.data || []);
      setPlanDe(Object.fromEntries((ca.data || []).map((a: any) => [a.chain_id, a.plan_id])));
    } catch (err: any) {
      setError(err.message || "No se pudieron cargar los restaurantes.");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenNew = () => setShowModal(true);

  // Cerrar el menú de plan con Escape o al tocar fuera
  useEffect(() => {
    if (!menuPlan) return;
    const cerrar = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest?.('.gd-plan-pick')) setMenuPlan(null);
    };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', cerrar);
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', cerrar); };
  }, [menuPlan]);

  const cambiarPlan = async (chainId: string, planId: string | null) => {
    setMenuPlan(null);
    if ((planDe[chainId] || null) === planId) return;
    setGuardandoPlan(chainId);
    const fila = { chain_id: chainId, plan_id: planId, plan_since: planId ? new Date().toISOString().slice(0, 10) : null, updated_at: new Date().toISOString() };
    const { error: err } = await (supabase as any).from('chain_accounts').upsert(fila, { onConflict: 'chain_id' });
    setGuardandoPlan(null);
    if (err) { setError(err.message || 'No se pudo cambiar el plan.'); return; }
    setPlanDe(m => ({ ...m, [chainId]: planId }));
  };

  const handleCardClick = (id: string) => {
    navigate(`/super-admin/chain/${id}`);
  };

  const filteredRestaurants = restaurants.filter(r => 
    r.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const totalLocales = restaurants.reduce((n, r) => n + r.locales.length, 0);

  return (
    <div className="gdash">
      <NewRestaurantModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onSuccess={fetchRestaurants}
      />

      <header className="gd-head">
        <div>
          <h1 className="gd-title">{view === 'resultados' ? 'Resultados' : view === 'restaurantes' ? 'Restaurantes' : 'Configuración'}</h1>
          <p className="gd-muted">
            {view === 'resultados' ? 'Ventas y comisiones de toda la red Gustati.app' : view === 'restaurantes' ? 'Los restaurantes de la red Gustati.app' : 'Ajustes generales de la plataforma'}
          </p>
        </div>

        {view === 'restaurantes' && (
          <div className="gd-actions">
            <div className="gd-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                className="gd-input"
                aria-label="Buscar restaurante"
                placeholder="Buscar restaurante"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <button type="button" className="gd-btn gd-btn-primary" onClick={handleOpenNew}>
              <Plus size={16} aria-hidden="true" />
              Nuevo restaurante
            </button>
          </div>
        )}
      </header>

      {view === 'resultados' && (<section className="gd-card" aria-label="Números del negocio" style={{ gap: 24 }}>
        <div className="gd-section-head" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <h2 className="gd-heading">Números del negocio</h2>
            <p className="gd-muted">Cobros pagados en todos los locales. La comisión es una estimación según los tramos vigentes; se liquida aparte.</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Período">
            <button type="button" className={`gd-btn ${periodo === 'mes' ? 'gd-btn-primary' : ''}`} aria-pressed={periodo === 'mes'} onClick={() => setPeriodo('mes')}>Este mes</button>
            <button type="button" className={`gd-btn ${periodo === 'anio' ? 'gd-btn-primary' : ''}`} aria-pressed={periodo === 'anio'} onClick={() => setPeriodo('anio')}>Este año</button>
          </div>
        </div>

        {negocio.error && <p className="gd-muted" role="alert">{negocio.error}</p>}

        <dl className="gd-strip">
          <div>
            <dt>Ventas de los locales</dt>
            <dd className="gd-display">{negocio.cargado ? formatArs(resumenNegocio.tot.ventas) : '-'}</dd>
          </div>
          <div>
            <dt>Comisión para Gustati</dt>
            <dd className="gd-display">{negocio.cargado ? formatArs(resumenNegocio.tot.comision) : '-'}</dd>
          </div>
          <div>
            <dt>Comisión promedio</dt>
            <dd className="gd-display">{negocio.cargado && resumenNegocio.tot.ventas > 0 ? formatFeePercent((resumenNegocio.tot.comision / resumenNegocio.tot.ventas) * 10000) : '-'}</dd>
          </div>
          <div>
            <dt>Cobros pagados</dt>
            <dd className="gd-display">{negocio.cargado ? resumenNegocio.tot.tx.toLocaleString('es-AR') : '-'}</dd>
          </div>
          <div>
            <dt>Cobro promedio</dt>
            <dd className="gd-display">{negocio.cargado && resumenNegocio.tot.tx > 0 ? formatArs(resumenNegocio.tot.ventas / resumenNegocio.tot.tx) : '-'}</dd>
          </div>
        </dl>

        {negocio.cargado && restaurants.length > 0 && (
          <table className="gd-fee-table" aria-label="Detalle por restaurante">
            <thead>
              <tr><th>Restaurante</th><th>Tramo comisión</th><th># ventas</th><th>$ ventas</th><th>Comisión Gustati</th></tr>
            </thead>
            <tbody>
              {[...restaurants]
                .map(r => ({ r, f: resumenNegocio.filas[r.id] || { tx: 0, ventas: 0, comision: 0 } }))
                .sort((a, b) => b.f.ventas - a.f.ventas)
                .map(({ r, f }) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>
                      {(() => {
                        const t = resumenNegocio.tramos[r.id];
                        if (!t?.tier) return '-';
                        return (
                          <>
                            Tramo {t.tier.sort_order} - <strong>{formatFeePercent(t.tier.fee_bps)}</strong>
                            {t.propio && <span className="gd-muted"> (acuerdo propio)</span>}
                          </>
                        );
                      })()}
                    </td>
                    <td>{f.tx.toLocaleString('es-AR')}</td>
                    <td>{formatArs(f.ventas)}</td>
                    <td>{formatArs(f.comision)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}

        <dl className="gd-strip">
          <div><dt>Restaurantes</dt><dd>{loading ? '-' : restaurants.length}</dd></div>
          <div><dt>Locales</dt><dd>{loading ? '-' : totalLocales}</dd></div>
          <div><dt>Versión de la plataforma</dt><dd>v1.4.2</dd></div>
        </dl>
      </section>)}

      {view === 'configuracion' && (<>
      <PlatformFeePanel
        chainId={null}
        editable
        title="Tramos globales de comisión"
        subtitle="Valen para todos los restaurantes, salvo los que tengan un acuerdo propio (se define en la ficha de cada restaurante). Todos los locales de un restaurante usan la misma comisión. Liquidación aparte; no se descuenta en MP."
      />
      <PlatformAccountPanel />
      </>)}

      {error && (
        <div className="gd-banner" role="alert">
          <AlertTriangle size={20} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="gd-btn" onClick={fetchRestaurants}>Reintentar</button>
        </div>
      )}

      {view === 'restaurantes' && (<section aria-labelledby="gd-restaurantes" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div className="gd-section-head">
          <h2 id="gd-restaurantes" className="gd-heading">Restaurantes</h2>
          {!loading && <span className="gd-muted">{filteredRestaurants.length} {filteredRestaurants.length === 1 ? 'resultado' : 'resultados'}</span>}
        </div>

        {loading ? (
          <div className="gd-rest-grid" aria-hidden="true">
            {[0, 1, 2, 3].map(n => <div key={n} className="gd-skel gd-skel-card" />)}
          </div>
        ) : filteredRestaurants.length > 0 ? (
          <ul className="gd-rest-grid">
            {filteredRestaurants.map(rest => (
              <li key={rest.id} className={`gd-rest${menuPlan === rest.id ? ' is-menu' : ''}`} onClick={() => handleCardClick(rest.id)}>
                <div className="gd-rest-top">
                  <div className="gd-logo">
                    {rest.logo_url ? (
                      <img src={rest.logo_url} alt="" />
                    ) : (
                      <span aria-hidden="true">{rest.name.substring(0, 2).toUpperCase()}</span>
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h3>{rest.name}</h3>
                    <p className="gd-muted">{rest.locales.length} {rest.locales.length === 1 ? 'local' : 'locales'}</p>
                  </div>
                </div>
                <p className="gd-muted">{MENU_MODES.find(m => m.value === rest.menu_mode)?.title}</p>
                {(() => {
                  const actual = planes.find(p => p.id === planDe[rest.id]);
                  const abierto = menuPlan === rest.id;
                  return (
                    <div className="gd-plan-pick" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`gd-plan-chip${actual ? '' : ' is-none'}`}
                        aria-haspopup="menu"
                        aria-expanded={abierto}
                        aria-label={`Plan de ${rest.name}: ${actual?.name || 'sin plan'}. Cambiar plan`}
                        disabled={guardandoPlan === rest.id}
                        onClick={() => setMenuPlan(abierto ? null : rest.id)}
                      >
                        {guardandoPlan === rest.id ? 'Guardando…' : actual ? `Plan ${actual.name}` : 'Sin plan'}
                        <ChevronDown size={14} aria-hidden="true" />
                      </button>
                      {abierto && (
                        <ul className="gd-plan-menu" role="menu" aria-label={`Planes para ${rest.name}`}>
                          {[...planes.filter(p => p.active || p.id === planDe[rest.id]), { id: '', name: 'Sin plan', active: true }].map(p => {
                            const sel = (planDe[rest.id] || '') === p.id;
                            return (
                              <li key={p.id || 'none'} role="none">
                                <button type="button" role="menuitemradio" aria-checked={sel} onClick={() => cambiarPlan(rest.id, p.id || null)}>
                                  <span>{p.id ? `Plan ${p.name}` : p.name}</span>
                                  {sel && <Check size={16} aria-hidden="true" />}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })()}
                <button
                  type="button"
                  className="gd-btn"
                  aria-label={`Ver locales de ${rest.name}`}
                  onClick={(e) => { e.stopPropagation(); handleCardClick(rest.id); }}
                >
                  Ver locales <ArrowUpRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="gd-empty-box">
            {searchTerm ? 'Ningún restaurante coincide con la búsqueda.' : 'Aún no hay restaurantes. Crea el primero con «Nuevo restaurante».'}
          </p>
        )}
      </section>)}
    </div>
  );
};

export default SuperAdminPage;
