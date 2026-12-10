import React, { useEffect, useMemo, useState } from 'react';
import { BrainCircuit, Loader2, Sparkles, AlertTriangle, Lightbulb, ThumbsUp, Info } from 'lucide-react';
import { supabase } from '../supabase';
import { formatArs } from '../lib/platformFee';
import { Analisis, Hallazgo, DIAS, agruparPorCadena, hallazgos, indicadores, pct } from '../lib/businessInsights';
import '../pages/dashboard.css';

type Props = { scope: 'plataforma' | 'restaurante'; chainId?: string; titulo?: string };

const PERIODOS = [
  { key: '30', label: '30 días', dias: 30 },
  { key: '90', label: '90 días', dias: 90 },
  { key: '365', label: '12 meses', dias: 365 },
  { key: 'todo', label: 'Todo', dias: 0 },
];

const num = (n: number | null | undefined, dec = 0) =>
  n === null || n === undefined ? '-' : n.toLocaleString('es-AR', { maximumFractionDigits: dec });
const ars = (n: number | null | undefined) => (n === null || n === undefined ? '-' : formatArs(n));

const TONO: Record<Hallazgo['tono'], { icon: any; color: string; bg: string; etiqueta: string }> = {
  atencion: { icon: AlertTriangle, color: '#b45309', bg: '#fef3c7', etiqueta: 'Atención' },
  oportunidad: { icon: Lightbulb, color: '#a14515', bg: '#fdf3ec', etiqueta: 'Oportunidad' },
  positivo: { icon: ThumbsUp, color: '#047857', bg: '#d1fae5', etiqueta: 'Bien' },
  info: { icon: Info, color: '#57534e', bg: '#f5f1ea', etiqueta: 'Dato' },
};

const Barras: React.FC<{ filas: { etiqueta: string; valor: number; texto?: string }[]; vacio?: string }> = ({ filas, vacio }) => {
  const max = Math.max(1, ...filas.map(f => f.valor));
  if (filas.length === 0) return <p className="gd-muted">{vacio || 'Sin datos todavía.'}</p>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {filas.map(f => (
        <div key={f.etiqueta} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 90px', alignItems: 'center', gap: 12 }}>
          <span className="gd-muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.etiqueta}</span>
          <div style={{ background: 'var(--gd-gold-soft, #f5ecd9)', borderRadius: 999, height: 10, overflow: 'hidden' }}>
            <div style={{ width: `${(f.valor / max) * 100}%`, height: '100%', background: 'var(--gd-accent, #c2561a)', borderRadius: 999 }} />
          </div>
          <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{f.texto ?? num(f.valor)}</span>
        </div>
      ))}
    </div>
  );
};

const BusinessAnalysis: React.FC<Props> = ({ scope, chainId, titulo }) => {
  const [periodo, setPeriodo] = useState('90');
  const [data, setData] = useState<Analisis | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ia, setIa] = useState<{ cargando: boolean; texto: string | null; error: string | null }>({ cargando: false, texto: null, error: null });

  const desde = useMemo(() => {
    const p = PERIODOS.find(x => x.key === periodo)!;
    return p.dias ? new Date(Date.now() - p.dias * 86400000).toISOString() : null;
  }, [periodo]);

  useEffect(() => {
    let cancelado = false;
    setCargando(true);
    setError(null);
    setIa({ cargando: false, texto: null, error: null });
    (supabase as any)
      .rpc('business_analysis', { p_from: desde, p_chain: scope === 'restaurante' ? chainId : null })
      .then(({ data: d, error: e }: any) => {
        if (cancelado) return;
        if (e) setError(e.message || 'No se pudo cargar el análisis.');
        else setData(d as Analisis);
        setCargando(false);
      });
    return () => { cancelado = true; };
  }, [desde, scope, chainId]);

  const generarIA = async () => {
    setIa({ cargando: true, texto: null, error: null });
    const { data: r, error: e } = await supabase.functions.invoke('business-insights', {
      body: { alcance: scope, chainId: scope === 'restaurante' ? chainId : null, desde },
    });
    if (e) {
      let msg = 'No se pudo generar el análisis con IA.';
      try { const j = await (e as any).context?.json?.(); if (j?.error === 'sin_clave') msg = 'La IA todavía no está configurada: falta cargar la clave del servicio en Supabase.'; else if (j?.mensaje) msg = j.mensaje; } catch { /* sin detalle */ }
      setIa({ cargando: false, texto: null, error: msg });
      return;
    }
    setIa({ cargando: false, texto: (r as any)?.texto || null, error: (r as any)?.texto ? null : 'La IA no devolvió texto.' });
  };

  const k = data ? indicadores(data) : null;
  const lista = data ? hallazgos(data) : [];
  const cadenas = data && scope === 'plataforma' ? agruparPorCadena(data) : [];
  const totalVentasLocales = data ? data.por_local.reduce((s, l) => s + Number(l.ventas), 0) : 0;

  return (
    <div className="gdash">
      <header className="gd-head">
        <div>
          <h1 className="gd-title">{titulo || (scope === 'plataforma' ? 'Análisis del negocio' : 'Análisis del restaurante')}</h1>
          <p className="gd-muted">
            {scope === 'plataforma'
              ? 'Cómo se comporta toda la red: actividad, consumo, cobros y oportunidades para Gustati.'
              : 'Cómo consumen tus comensales y qué puedes mejorar en tus locales.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Período">
          {PERIODOS.map(p => (
            <button key={p.key} type="button" aria-pressed={periodo === p.key} onClick={() => setPeriodo(p.key)} className={`gd-btn ${periodo === p.key ? 'gd-btn-primary' : ''}`}>{p.label}</button>
          ))}
        </div>
      </header>

      {error && <div className="gd-banner" role="alert"><AlertTriangle size={20} aria-hidden="true" /><p>{error}</p></div>}
      {cargando && !data && <p className="gd-muted">Calculando…</p>}

      {data && k && (
        <>
          <section className="gd-card" aria-label="Indicadores" style={{ gap: 24, opacity: cargando ? 0.6 : 1 }}>
            <dl className="gd-strip">
              <div><dt>Pedidos</dt><dd className="gd-display">{num(k.pedidos)}</dd></div>
              <div><dt>Ventas en pedidos</dt><dd className="gd-display">{ars(k.ventas)}</dd></div>
              <div><dt>Ticket promedio</dt><dd className="gd-display">{ars(k.ticketPromedio)}</dd></div>
              <div><dt>Comensales</dt><dd className="gd-display">{num(k.comensales)}</dd></div>
            </dl>
            <dl className="gd-strip">
              <div><dt>Comensales por pedido</dt><dd className="gd-display">{num(k.comensalesPorPedido, 1)}</dd></div>
              <div><dt>Ticket por comensal</dt><dd className="gd-display">{ars(k.ticketPorComensal)}</dd></div>
              <div><dt>Platos por pedido</dt><dd className="gd-display">{num(k.platosPorPedido, 1)}</dd></div>
              <div><dt>Platos por comensal</dt><dd className="gd-display">{num(k.platosPorComensal, 1)}</dd></div>
            </dl>
            <p className="gd-muted" style={{ margin: 0 }}>
              Pedidos cancelados no incluidos. {num(data.totales.pedidos_abiertos)} abiertos y {num(data.totales.pedidos_cerrados)} cerrados.
              {k.coberturaComensales !== null && k.coberturaComensales < 100 && ` La cantidad de comensales está cargada en ${num(k.coberturaComensales)}% de los pedidos.`}
            </p>
          </section>

          <section className="gd-card" aria-label="Hallazgos" style={{ gap: 16 }}>
            <div className="gd-section-head" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div>
                <h2 className="gd-heading">Hallazgos y recomendaciones</h2>
                <p className="gd-muted">Detectados automáticamente a partir de los números de este período.</p>
              </div>
              <button type="button" className="gd-btn gd-btn-primary" onClick={generarIA} disabled={ia.cargando}>
                {ia.cargando ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
                Análisis con IA
              </button>
            </div>

            {lista.map(h => {
              const t = TONO[h.tono];
              return (
                <div key={h.titulo} style={{ display: 'flex', gap: 12, padding: 16, borderRadius: 12, background: t.bg }}>
                  <t.icon size={20} color={t.color} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <div>
                    <p style={{ margin: 0, fontWeight: 600 }}><span style={{ color: t.color, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, marginRight: 8 }}>{t.etiqueta}</span>{h.titulo}</p>
                    <p className="gd-muted" style={{ margin: '4px 0 0' }}>{h.detalle}</p>
                  </div>
                </div>
              );
            })}

            {(ia.texto || ia.error) && (
              <div style={{ borderTop: '1px solid var(--gd-border, #eee)', paddingTop: 16 }}>
                <p style={{ margin: '0 0 8px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}><BrainCircuit size={18} aria-hidden="true" /> Lectura de la IA</p>
                {ia.error && <p className="gd-muted" role="alert">{ia.error}</p>}
                {ia.texto && ia.texto.split('\n').filter(l => l.trim()).map((l, i) => (
                  <p key={i} style={{ margin: '0 0 8px' }}>{l.replace(/^[-*•]\s*/, '• ').replace(/\*\*/g, '')}</p>
                ))}
              </div>
            )}
          </section>

          {scope === 'plataforma' && (
            <section className="gd-card" aria-label="Restaurantes" style={{ gap: 16 }}>
              <h2 className="gd-heading">Restaurantes</h2>
              <table className="gd-fee-table">
                <thead><tr><th>Restaurante</th><th>Locales</th><th># pedidos</th><th>$ ventas</th><th>Ticket</th><th>Platos / pedido</th><th>% de ventas</th></tr></thead>
                <tbody>
                  {cadenas.map(c => (
                    <tr key={c.id}>
                      <td>{c.nombre}</td><td>{c.locales}</td><td>{num(c.pedidos)}</td><td>{ars(c.ventas)}</td>
                      <td>{c.pedidos ? ars(c.ventas / c.pedidos) : '-'}</td>
                      <td>{c.pedidosConPlatos ? num(c.platos / c.pedidosConPlatos, 1) : '-'}</td>
                      <td>{num(pct(c.ventas, totalVentasLocales), 0)}{totalVentasLocales ? '%' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="gd-card" aria-label="Locales" style={{ gap: 16 }}>
            <h2 className="gd-heading">{scope === 'plataforma' ? 'Locales' : 'Comparación de locales'}</h2>
            <table className="gd-fee-table">
              <thead><tr><th>Local</th>{scope === 'plataforma' && <th>Restaurante</th>}<th># pedidos</th><th>$ ventas</th><th>Ticket</th><th>Comensales</th><th>Platos / pedido</th></tr></thead>
              <tbody>
                {data.por_local.map(l => (
                  <tr key={l.branch_id}>
                    <td>{l.local}</td>{scope === 'plataforma' && <td>{l.cadena || '-'}</td>}
                    <td>{num(l.pedidos)}</td><td>{ars(Number(l.ventas))}</td>
                    <td>{l.pedidos ? ars(Number(l.ventas) / l.pedidos) : '-'}</td>
                    <td>{num(l.comensales)}</td>
                    <td>{l.pedidos_con_platos ? num(Number(l.platos) / l.pedidos_con_platos, 1) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 24 }}>
            <section className="gd-card" aria-label="Pedidos por día" style={{ gap: 16 }}>
              <h2 className="gd-heading">Pedidos por día de la semana</h2>
              <Barras filas={[1, 2, 3, 4, 5, 6, 0].map(d => ({ etiqueta: DIAS[d], valor: data.por_dia_semana.find(x => x.dow === d)?.pedidos || 0 }))} />
            </section>
            <section className="gd-card" aria-label="Pedidos por hora" style={{ gap: 16 }}>
              <h2 className="gd-heading">Pedidos por hora</h2>
              <Barras filas={data.por_hora.map(h => ({ etiqueta: `${String(h.hora).padStart(2, '0')}:00`, valor: h.pedidos }))} vacio="Todavía no hay pedidos para mostrar horarios." />
            </section>
            <section className="gd-card" aria-label="Platos más pedidos" style={{ gap: 16 }}>
              <h2 className="gd-heading">Platos más pedidos</h2>
              <Barras filas={data.top_platos.map(p => ({ etiqueta: p.nombre, valor: p.cantidad, texto: `${num(p.cantidad)} u.` }))} />
              {data.menu.total > 0 && <p className="gd-muted" style={{ margin: 0 }}>{num(data.menu.sin_pedidos)} de {num(data.menu.total)} platos de la carta no tuvieron pedidos.</p>}
            </section>
            <section className="gd-card" aria-label="Cobros" style={{ gap: 16 }}>
              <h2 className="gd-heading">Cobros por medio de pago</h2>
              <Barras filas={data.medios_pago.map(m => ({ etiqueta: m.metodo, valor: m.cobros, texto: `${num(m.cobros)} · ${ars(Number(m.monto))}` }))} vacio="Todavía no hay cobros pagados." />
              {data.pedidos_con_cobro > 0 && <p className="gd-muted" style={{ margin: 0 }}>{num(data.pagos_divididos)} de {num(data.pedidos_con_cobro)} mesas con cobro dividieron la cuenta.</p>}
            </section>
            <section className="gd-card" aria-label="Tamaño de mesa" style={{ gap: 16 }}>
              <h2 className="gd-heading">Tamaño de las mesas</h2>
              <Barras filas={data.distribucion_comensales.map(d => ({ etiqueta: `${d.comensales} ${d.comensales === 1 ? 'comensal' : 'comensales'}`, valor: d.pedidos, texto: `${num(d.pedidos)} pedidos` }))} vacio="Sin datos de comensales." />
            </section>
            <section className="gd-card" aria-label="Reseñas" style={{ gap: 16 }}>
              <h2 className="gd-heading">Reseñas</h2>
              {data.resenas.cantidad > 0 ? (
                <dl className="gd-strip">
                  <div><dt>Cantidad</dt><dd className="gd-display">{num(data.resenas.cantidad)}</dd></div>
                  <div><dt>Local</dt><dd className="gd-display">{num(data.resenas.promedio_local, 1)}</dd></div>
                  <div><dt>Meseros</dt><dd className="gd-display">{num(data.resenas.promedio_mesero, 1)}</dd></div>
                </dl>
              ) : <p className="gd-muted">Todavía no hay reseñas en este período.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
};

export default BusinessAnalysis;
