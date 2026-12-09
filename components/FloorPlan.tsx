import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Check, X, RotateCw, Trash2, Loader2, Square, Circle, Plus, Minus, RectangleHorizontal } from 'lucide-react';
import { supabase } from '../supabase';
import { Table } from '../types';

// Plano del salón: todo se guarda en restaurant_floor_plans.layout (jsonb), en unidades del lienzo.
const W = 1000;
const H = 640;
const GRID = 10;

// Mientras carga ya se muestra la pantalla completa (sin pasos intermedios dentro de la página)
const PlanSkeleton = () => (
  <div className="fixed inset-0 z-[60] bg-gray-50 p-4 md:p-6" aria-busy="true">
    <div className="h-14 w-14 rounded-full bg-white animate-pulse" />
    <div className="mt-6 h-[60vh] bg-white rounded-3xl animate-pulse border border-gray-100" />
  </div>
);

type Pt = { x: number; y: number };
type ItemType = 'entrada' | 'cocina' | 'barra' | 'columna' | 'escalera' | 'bano' | 'pared';
interface Item { id: string; type: ItemType; x: number; y: number; w: number; h: number; rot: number }
type Forma = 'round' | 'rect' | 'square';
interface Placed { x: number; y: number; shape: Forma }
interface Layout { room: Pt[]; items: Item[]; tables: Record<string, Placed> }

const ITEM_DEFS: Record<ItemType, { label: string; w: number; h: number; fill: string; stroke: string }> = {
  entrada: { label: 'Entrada', w: 90, h: 20, fill: '#e8b04b', stroke: '#b9862a' },
  cocina: { label: 'Cocina', w: 110, h: 20, fill: '#7a6a5f', stroke: '#3b2820' },
  barra: { label: 'Barra', w: 200, h: 50, fill: '#d9c3a5', stroke: '#8a6d4b' },
  columna: { label: '', w: 24, h: 24, fill: '#a79e95', stroke: '#7a6a5f' },
  escalera: { label: 'Escalera', w: 90, h: 70, fill: '#efe5d6', stroke: '#8a6d4b' },
  bano: { label: 'Baños', w: 110, h: 80, fill: '#e6edf0', stroke: '#7a8c93' },
  pared: { label: '', w: 160, h: 8, fill: '#3b2820', stroke: '#3b2820' },
};

const RECT_ROOM: Pt[] = [{ x: 60, y: 60 }, { x: 940, y: 60 }, { x: 940, y: 580 }, { x: 60, y: 580 }];
const L_ROOM: Pt[] = [{ x: 60, y: 60 }, { x: 560, y: 60 }, { x: 560, y: 300 }, { x: 940, y: 300 }, { x: 940, y: 580 }, { x: 60, y: 580 }];

// Geometría de una mesa con sus sillas (una por cada lugar de capacidad), vista desde arriba
interface Chair { x: number; y: number; rot: number }
const mesaGeom = (shape: Forma, n: number) => {
  const sillas: Chair[] = [];
  if (shape === 'square') {
    // cuadrada: sillas repartidas por los cuatro lados (arriba, abajo, izquierda, derecha)
    const cnt = [0, 0, 0, 0];
    for (let k = 0; k < n; k++) cnt[k % 4]++;
    const lado = Math.max(64, Math.max(...cnt) * 40 + 16), h = lado / 2;
    const fila = (c: number, f: (t: number) => Chair) => { for (let k = 0; k < c; k++) sillas.push(f(-h + (lado / c) * (k + 0.5))); };
    fila(cnt[0], t => ({ x: t, y: -h - 13, rot: 180 }));
    fila(cnt[1], t => ({ x: t, y: h + 13, rot: 0 }));
    fila(cnt[2], t => ({ x: -h - 13, y: t, rot: 90 }));
    fila(cnt[3], t => ({ x: h + 13, y: t, rot: -90 }));
    return { w: lado, h: lado, r: 0, sillas, ext: h + 30 };
  }
  if (shape === 'round') {
    const r = Math.max(30, 12 + n * 5.5);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 - Math.PI / 2;
      sillas.push({ x: Math.cos(a) * (r + 13), y: Math.sin(a) * (r + 13), rot: (a * 180) / Math.PI + 90 });
    }
    return { w: r * 2, h: r * 2, r, sillas, ext: r + 30 };
  }
  // rectangular: sillas a lo largo de los dos lados y, si son muchas, una en cada cabecera
  const cabeceras = n >= 6 ? 2 : 0;
  const lados = n - cabeceras, arriba = Math.ceil(lados / 2), abajo = Math.floor(lados / 2);
  const w = Math.max(90, Math.max(arriba, 1) * 44 + 12), h = 56;
  const fila = (cnt: number, y: number, rot: number) => { for (let k = 0; k < cnt; k++) sillas.push({ x: -w / 2 + (w / cnt) * (k + 0.5), y, rot }); };
  fila(arriba, -h / 2 - 13, 180); fila(abajo, h / 2 + 13, 0);
  if (cabeceras) { sillas.push({ x: -w / 2 - 13, y: 0, rot: 90 }, { x: w / 2 + 13, y: 0, rot: -90 }); }
  return { w, h, r: 0, sillas, ext: Math.max(w / 2, h / 2) + 30 };
};

const snap = (v: number) => Math.round(v / GRID) * GRID;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const uid = () => Math.random().toString(36).slice(2, 9);

interface Props {
  restaurantId: string;
  tables: Table[];
  waiterName: (id: string | null) => string | null;
  restaurantName?: string;
  onExit: () => void;
  // Si se pasa, al tocar una mesa con cuenta se delega el detalle (p. ej. al modal completo de Pedidos)
  onOpenTable?: (tableId: string) => void;
}

type Drag =
  | { kind: 'item'; id: string; dx: number; dy: number }
  | { kind: 'resize'; id: string }
  | { kind: 'table'; id: string; dx: number; dy: number }
  | { kind: 'vertex'; i: number }
  | null;

const FloorPlan: React.FC<Props> = ({ restaurantId, tables, waiterName, restaurantName, onExit, onOpenTable }) => {
  const [layout, setLayout] = useState<Layout>({ room: RECT_ROOM, items: [], tables: {} });
  const [saved, setSaved] = useState<Layout | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selItem, setSelItem] = useState<string | null>(null);
  const [selTable, setSelTable] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  useEffect(() => { (supabase as any).from('restaurants').select('logo_url').eq('id', restaurantId).maybeSingle().then(({ data }: any) => setLogoUrl(data?.logo_url ?? null)); }, [restaurantId]);
  const [alerts, setAlerts] = useState<Set<string>>(new Set());
  const [detailTable, setDetailTable] = useState<string | null>(null);
  const [detail, setDetail] = useState<any[] | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [comensales, setComensales] = useState<Record<string, number>>({});
  // Envíos esperando que cocina comience la preparación (el mismo criterio del indicador rojo de las tarjetas)
  const [porComenzar, setPorComenzar] = useState<Record<string, number>>({});
  const tablesRef = useRef(tables);
  tablesRef.current = tables;

  // Aviso en vivo: cuando llega un pedido (o un envío nuevo) la mesa se marca hasta que alguien la toca
  useEffect(() => {
    const marcar = (tableId?: string | null) => { if (tableId) setAlerts(prev => new Set(prev).add(tableId)); };
    const ch = supabase.channel('plan-pedidos-' + restaurantId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` }, (pl: any) => marcar(pl.new?.table_id))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_batches' }, async (pl: any) => {
        if (pl.new?.status === 'CREADO') return;
        const { data } = await (supabase as any).from('orders').select('table_id').eq('id', pl.new.order_id).eq('restaurant_id', restaurantId).maybeSingle();
        marcar(data?.table_id);
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [restaurantId]);

  // Comensales reales sentados: los de la cuenta abierta de cada mesa
  const cargarComensales = async () => {
    const { data } = await (supabase as any).from('orders')
      .select('table_id, order_guests(id), order_batches(status)')
      .eq('restaurant_id', restaurantId).in('status', ['ABIERTO', 'SOLICITADO']);
    const m: Record<string, number> = {};
    (data || []).forEach((o: any) => { if (o.table_id) m[o.table_id] = (m[o.table_id] || 0) + (o.order_guests?.length || 0); });
    setComensales(m);
    const pc: Record<string, number> = {};
    (data || []).forEach((o: any) => { if (o.table_id) pc[o.table_id] = (pc[o.table_id] || 0) + (o.order_batches || []).filter((b: any) => b.status === 'ENVIADO').length; });
    setPorComenzar(pc);
  };
  useEffect(() => {
    cargarComensales();
    const ch = supabase.channel('plan-comensales-' + restaurantId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_guests' }, () => cargarComensales())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_batches' }, () => cargarComensales())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` }, () => cargarComensales())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [restaurantId]);

  const openDetail = async (tableId: string) => {
    setAlerts(prev => { const n = new Set(prev); n.delete(tableId); return n; });
    setDetailTable(tableId); setDetail(null); setDetailLoading(true);
    const { data } = await supabase.from('orders')
      .select('id, status, total_amount, order_batches(id, batch_number, status, created_at, order_items(id, status, quantity, unit_price, price, notes, guest_name, menu_items(name)))')
      .eq('restaurant_id', restaurantId).eq('table_id', tableId).in('status', ['ABIERTO', 'SOLICITADO']);
    setDetail((data as any[]) ?? []);
    setDetailLoading(false);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error: e } = await (supabase as any).from('restaurant_floor_plans').select('layout').eq('restaurant_id', restaurantId).maybeSingle();
      if (!alive) return;
      if (e) setError('No se pudo cargar el plano.');
      const l = data?.layout as Partial<Layout> | undefined;
      const next: Layout = { room: l?.room?.length ? l.room : RECT_ROOM, items: l?.items ?? [], tables: l?.tables ?? {} };
      setLayout(next);
      setSaved(next);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [restaurantId]);

  const unplaced = useMemo(() => tables.filter(t => !layout.tables[t.id]), [tables, layout.tables]);

  const toSvg = (e: React.PointerEvent | PointerEvent): Pt => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: p.y };
  };

  const startDrag = (e: React.PointerEvent, d: NonNullable<Drag>) => {
    if (!editing) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = d;
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toSvg(e);
    setLayout(prev => {
      if (d.kind === 'item') return { ...prev, items: prev.items.map(i => i.id === d.id ? { ...i, x: clamp(snap(p.x - d.dx), 0, W), y: clamp(snap(p.y - d.dy), 0, H) } : i) };
      if (d.kind === 'resize') return { ...prev, items: prev.items.map(i => {
        if (i.id !== d.id) return i;
        // Se mide en el eje del propio elemento (deshaciendo su giro) para que deformar no cambie su orientación
        const r = (-i.rot * Math.PI) / 180, dx = p.x - i.x, dy = p.y - i.y;
        const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
        return { ...i, w: clamp(snap(Math.abs(lx) * 2), 10, 600), h: clamp(snap(Math.abs(ly) * 2), 6, 600) };
      }) };
      if (d.kind === 'table') return { ...prev, tables: { ...prev.tables, [d.id]: { ...prev.tables[d.id], x: clamp(snap(p.x - d.dx), 20, W - 20), y: clamp(snap(p.y - d.dy), 20, H - 20) } } };
      if (d.kind === 'vertex') return { ...prev, room: prev.room.map((v, i) => i === d.i ? { x: clamp(snap(p.x), 0, W), y: clamp(snap(p.y), 0, H) } : v) };
      return prev;
    });
  };
  const endDrag = () => { drag.current = null; };

  const addItem = (type: ItemType) => {
    const def = ITEM_DEFS[type];
    const id = uid();
    setLayout(p => ({ ...p, items: [...p.items, { id, type, x: 500, y: 320, w: def.w, h: def.h, rot: 0 }] }));
    setSelItem(id); setSelTable(null);
  };
  const placeTable = (t: Table) => {
    setLayout(p => ({ ...p, tables: { ...p.tables, [t.id]: { x: clamp(160 + (Object.keys(p.tables).length % 8) * 100, 20, W - 20), y: 140 + Math.floor(Object.keys(p.tables).length / 8) * 100, shape: t.capacity > 4 ? 'rect' : 'round' } } }));
    setSelTable(t.id); setSelItem(null);
  };
  const removeTableFromPlan = (id: string) => {
    setLayout(p => { const t = { ...p.tables }; delete t[id]; return { ...p, tables: t }; });
    setSelTable(null);
  };
  const rotateSel = (deg = 90) => setLayout(p => ({ ...p, items: p.items.map(i => i.id === selItem ? { ...i, rot: (i.rot + deg + 360) % 360 } : i) }));
  const addVertex = (i: number) => setLayout(p => {
    const a = p.room[i], b = p.room[(i + 1) % p.room.length];
    const room = [...p.room]; room.splice(i + 1, 0, { x: snap((a.x + b.x) / 2), y: snap((a.y + b.y) / 2) });
    return { ...p, room };
  });
  const removeVertex = (i: number) => setLayout(p => p.room.length > 3 ? { ...p, room: p.room.filter((_, k) => k !== i) } : p);

  const save = async () => {
    setSaving(true); setError(null);
    const { error: e } = await (supabase as any).from('restaurant_floor_plans').upsert({ restaurant_id: restaurantId, layout, updated_at: new Date().toISOString() });
    setSaving(false);
    if (e) { setError('No se pudo guardar el plano. Inténtalo de nuevo.'); return; }
    setSaved(layout); setEditing(false); setSelItem(null); setSelTable(null);
  };
  const cancel = () => { if (saved) setLayout(saved); setEditing(false); setSelItem(null); setSelTable(null); setError(null); };

  const roomPath = layout.room.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ') + ' Z';
  const selected = layout.items.find(i => i.id === selItem);
  const selTableObj = tables.find(t => t.id === selTable);

  if (loading) return <PlanSkeleton />;

  const tableNode = (t: Table) => {
    const pl = layout.tables[t.id];
    if (!pl) return null;
    const occ = t.status === 'Ocupada';
    const isSel = selTable === t.id;
    const g = mesaGeom(pl.shape, Math.max(1, Math.min(t.capacity || 1, 14)));
    const ocupadas = Math.min(comensales[t.id] || 0, g.sillas.length);
    const pendientes = porComenzar[t.id] || 0;
    const llama = !editing && (pendientes > 0 || alerts.has(t.id));
    const common = {
      // Naranja = requiere atención; ocupada sin pendientes = arena neutra; libre = blanca
      fill: llama ? '#c2561a' : occ ? '#e9dcc6' : '#ffffff',
      stroke: isSel ? '#3b2820' : llama ? '#c2561a' : occ ? '#8a6d4b' : '#c9c1b8',
      strokeWidth: isSel ? 4 : 2.5,
    };
    return (
      <g key={t.id} transform={`translate(${pl.x} ${pl.y})`} style={{ cursor: editing ? 'grab' : 'pointer' }}
        onPointerDown={e => { setSelTable(t.id); setSelItem(null); startDrag(e, { kind: 'table', id: t.id, dx: toSvg(e).x - pl.x, dy: toSvg(e).y - pl.y }); }}
        onClick={() => { if (editing || !(occ || alerts.has(t.id))) return; if (onOpenTable) { setAlerts(prev => { const n = new Set(prev); n.delete(t.id); return n; }); onOpenTable(t.id); } else openDetail(t.id); }}>
        {g.sillas.map((c, k) => (
          <g key={k} transform={`translate(${c.x} ${c.y}) rotate(${c.rot})`}>
            <rect x={-10} y={-7} width={20} height={15} rx={5} fill={k < ocupadas ? '#d64545' : '#c9c1b8'} stroke={k < ocupadas ? '#a52f2f' : '#a79e95'} strokeWidth={1.5} />
            <rect x={-10} y={-9} width={20} height={5} rx={2.5} fill={k < ocupadas ? '#a52f2f' : '#a79e95'} />
          </g>
        ))}
        {pl.shape === 'round'
          ? <circle r={g.r} {...common}>{llama && <animate attributeName="fill" values={`${common.fill};#ef4444;${common.fill}`} dur="1.2s" repeatCount="indefinite" />}</circle>
          : <rect x={-g.w / 2} y={-g.h / 2} width={g.w} height={g.h} rx={12} {...common}>{llama && <animate attributeName="fill" values={`${common.fill};#ef4444;${common.fill}`} dur="1.2s" repeatCount="indefinite" />}</rect>}
        <text textAnchor="middle" dy="0.35em" fontSize={20} fontWeight={700} fill={llama ? '#fff' : '#3b2820'} style={{ pointerEvents: 'none' }}>{t.table_number}</text>
        {llama && (
          <g transform={`translate(${-g.w / 2 + 2} ${-g.h / 2 + 2})`} style={{ pointerEvents: 'none' }}>
            <circle r={13} fill="#ef4444" opacity={0.75}>
              <animate attributeName="r" values="13;24;13" dur="1.2s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.75;0;0.75" dur="1.2s" repeatCount="indefinite" />
            </circle>
            <circle r={13} fill="#dc2626" stroke="#fff" strokeWidth={2}>
              <animate attributeName="opacity" values="1;0.65;1" dur="1.2s" repeatCount="indefinite" />
            </circle>
            <text textAnchor="middle" dy="0.35em" fontSize={13} fontWeight={800} fill="#fff">{pendientes > 0 ? pendientes : '!'}</text>
          </g>
        )}
      </g>
    );
  };

  const btnActivo = 'px-3 py-2 rounded-lg text-xs font-medium border border-emerald-600 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600';
  const btn = 'px-3 py-2 rounded-lg text-xs font-medium border border-gray-200 bg-white hover:bg-gray-50 text-gray-700';

  return (
    <div className="fixed inset-0 z-[60] bg-gray-50 overflow-y-auto p-4 md:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-4 min-w-0">
          {logoUrl
            ? <img src={logoUrl} alt={restaurantName || 'Logo del local'} className="w-14 h-14 rounded-full object-cover border border-gray-100 shrink-0" />
            : restaurantName ? <span className="text-gray-400 text-lg shrink-0">{restaurantName}</span> : null}
        </div>
        <button onClick={() => { if (editing) cancel(); onExit(); }} className={btn + ' flex items-center gap-1'}><X size={14} /> Salir del plano</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-medium text-gray-900 mr-2">Plano del salón</h1>
        {!editing ? (
          <button onClick={() => setEditing(true)} className={btn + ' flex items-center gap-2'}><Pencil size={14} /> Editar plano</button>
        ) : (
          <>
            <button onClick={save} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium">{saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Guardar plano</button>
            <button onClick={cancel} className={btn + ' flex items-center gap-1'}><X size={14} /> Cancelar</button>
          </>
        )}
        {error && <span className="text-sm text-rose-600">{error}</span>}
        {!editing && <span className="text-sm text-gray-500 ml-auto">Toca una mesa para ver su estado y mesero.</span>}
      </div>

      {editing && (
        <div className="bg-white border border-gray-100 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500 mr-1">Forma del salón:</span>
            <button className={btn} onClick={() => setLayout(p => ({ ...p, room: RECT_ROOM }))}>Rectángulo</button>
            <button className={btn} onClick={() => setLayout(p => ({ ...p, room: L_ROOM }))}>Forma en L</button>
            <span className="text-xs text-gray-400">Arrastra los puntos para cambiar la forma; toca el «+» de una pared para añadir un punto y haz doble clic en un punto para quitarlo.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500 mr-1">Añadir:</span>
            {(Object.keys(ITEM_DEFS) as ItemType[]).map(t => (
              <button key={t} className={btn} onClick={() => addItem(t)}>
                {t === 'columna' ? 'Columna' : t === 'pared' ? 'Pared' : ITEM_DEFS[t].label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500 mr-1">Mesas sin ubicar:</span>
            {unplaced.length === 0 && <span className="text-xs text-gray-400">Todas las mesas están en el plano.</span>}
            {unplaced.map(t => <button key={t.id} className={btn} onClick={() => placeTable(t)}>Mesa {t.table_number}</button>)}
          </div>
          {/* La fila siempre ocupa su lugar: si apareciera al seleccionar, el plano bajaría y la mesa se movería bajo el dedo */}
          <div className="flex flex-wrap items-center gap-2 pt-2 min-h-[46px] border-t border-gray-100">
              <span className="text-xs text-gray-500 mr-1">Selección:</span>
              {!selected && !(selTable && layout.tables[selTable]) && <span className="text-xs text-gray-400">Toca una mesa o un elemento del plano para ver sus opciones.</span>}
              {selected && <>
                <button className={btn + ' flex items-center gap-1'} onClick={() => rotateSel(90)}><RotateCw size={14} /> Girar 90°</button>
                <button className={btn} onClick={() => rotateSel(-15)}>↺ 15°</button>
                <button className={btn} onClick={() => rotateSel(15)}>↻ 15°</button>
                <button className={btn + ' flex items-center gap-1 text-rose-600'} onClick={() => setConfirmDel(selected.id)}><Trash2 size={14} /> Eliminar</button>
              </>}
              {selTable && layout.tables[selTable] && <>
                <button aria-pressed={layout.tables[selTable].shape === 'round'} className={(layout.tables[selTable].shape === 'round' ? btnActivo : btn) + ' flex items-center gap-1'} onClick={() => setLayout(p => ({ ...p, tables: { ...p.tables, [selTable]: { ...p.tables[selTable], shape: 'round' } } }))}><Circle size={14} /> Redonda</button>
                <button aria-pressed={layout.tables[selTable].shape === 'square'} className={(layout.tables[selTable].shape === 'square' ? btnActivo : btn) + ' flex items-center gap-1'} onClick={() => setLayout(p => ({ ...p, tables: { ...p.tables, [selTable]: { ...p.tables[selTable], shape: 'square' } } }))}><Square size={14} /> Cuadrada</button>
                <button aria-pressed={layout.tables[selTable].shape === 'rect'} className={(layout.tables[selTable].shape === 'rect' ? btnActivo : btn) + ' flex items-center gap-1'} onClick={() => setLayout(p => ({ ...p, tables: { ...p.tables, [selTable]: { ...p.tables[selTable], shape: 'rect' } } }))}><RectangleHorizontal size={14} /> Rectangular</button>
                <button className={btn + ' flex items-center gap-1 text-rose-600'} onClick={() => setConfirmDel('t:' + selTable)}><Trash2 size={14} /> Quitar del plano</button>
              </>}
            </div>
        </div>
      )}

      <div className="bg-white border border-gray-100 rounded-3xl p-2 overflow-hidden">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto max-h-[calc(100dvh-170px)] select-none touch-none"
          onPointerMove={onMove} onPointerUp={endDrag} onPointerCancel={endDrag}
          onPointerDown={() => { setSelItem(null); setSelTable(null); }}>
          {editing && (
            <defs>
              <pattern id="fp-grid" width={GRID * 4} height={GRID * 4} patternUnits="userSpaceOnUse"><path d={`M${GRID * 4} 0H0V${GRID * 4}`} fill="none" stroke="#f0e8dc" strokeWidth={1} /></pattern>
            </defs>
          )}
          {editing && <rect width={W} height={H} fill="url(#fp-grid)" />}
          <path d={roomPath} fill="#fffdf9" stroke="#3b2820" strokeWidth={6} strokeLinejoin="round" />

          {layout.items.map(i => {
            const def = ITEM_DEFS[i.type];
            const isSel = selItem === i.id;
            return (
              <g key={i.id} transform={`translate(${i.x} ${i.y}) rotate(${i.rot})`} style={{ cursor: editing ? 'grab' : 'default' }}
                onPointerDown={e => { setSelItem(i.id); setSelTable(null); startDrag(e, { kind: 'item', id: i.id, dx: toSvg(e).x - i.x, dy: toSvg(e).y - i.y }); }}>
                {i.type === 'columna'
                  ? <rect x={-i.w / 2} y={-i.h / 2} width={i.w} height={i.h} fill={def.fill} stroke={isSel ? '#dc6e2d' : def.stroke} strokeWidth={isSel ? 4 : 2} />
                  : <rect x={-i.w / 2} y={-i.h / 2} width={i.w} height={i.h} rx={i.type === 'pared' ? 0 : 4} fill={def.fill} stroke={isSel ? '#dc6e2d' : def.stroke} strokeWidth={isSel ? 4 : 2} />}
                {def.label && (() => {
                  // El texto sigue la dirección larga de la forma y se achica hasta caber dentro de ella
                  const vertical = i.h > i.w;
                  const largo = vertical ? i.h : i.w, ancho = vertical ? i.w : i.h;
                  const fs = Math.max(6, Math.min(13, ancho * 0.7, (largo - 8) / (def.label.length * 0.6)));
                  return <text textAnchor="middle" dy="0.35em" fontSize={fs} fontWeight={600} transform={vertical ? 'rotate(-90)' : undefined} fill={i.type === 'cocina' ? '#fff' : '#3b2820'} style={{ pointerEvents: 'none' }}>{def.label}</text>;
                })()}
                {i.type === 'escalera' && Array.from({ length: 5 }).map((_, k) => <line key={k} x1={-i.w / 2} x2={i.w / 2} y1={-i.h / 2 + ((k + 1) * i.h) / 6} y2={-i.h / 2 + ((k + 1) * i.h) / 6} stroke="#8a6d4b" strokeWidth={1} style={{ pointerEvents: 'none' }} />)}
                {editing && isSel && <rect x={i.w / 2 - 7} y={i.h / 2 - 7} width={14} height={14} rx={3} fill="#dc6e2d" style={{ cursor: 'nwse-resize' }}
                  onPointerDown={e => startDrag(e, { kind: 'resize', id: i.id })} />}
              </g>
            );
          })}

          {tables.map(tableNode)}

          {editing && layout.room.map((v, i) => {
            const n = layout.room[(i + 1) % layout.room.length];
            return (
              <g key={i}>
                <g transform={`translate(${(v.x + n.x) / 2} ${(v.y + n.y) / 2})`} style={{ cursor: 'pointer' }} onPointerDown={e => { e.stopPropagation(); addVertex(i); }}>
                  <circle r={9} fill="#fff" stroke="#dc6e2d" strokeWidth={2} />
                  <path d="M-4 0H4M0 -4V4" stroke="#dc6e2d" strokeWidth={2} />
                </g>
                <circle cx={v.x} cy={v.y} r={9} fill="#dc6e2d" stroke="#fff" strokeWidth={2} style={{ cursor: 'move' }}
                  onPointerDown={e => startDrag(e, { kind: 'vertex', i })} onDoubleClick={() => removeVertex(i)} />
              </g>
            );
          })}
        </svg>
      </div>

      {!editing && alerts.size > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {[...alerts].map(id => { const t = tables.find(x => x.id === id); return t ? (
            <button key={id} onClick={() => { if (onOpenTable) { setAlerts(prev => { const n = new Set(prev); n.delete(id); return n; }); onOpenTable(id); } else openDetail(id); }} className="animate-pulse px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium">Mesa {t.table_number} recibió un pedido</button>
          ) : null; })}
        </div>
      )}

      {!editing && selTableObj && layout.tables[selTableObj.id] && selTableObj.status !== 'Ocupada' && (
        <div className="bg-white border border-gray-100 rounded-2xl p-4 flex flex-wrap items-center gap-6">
          <div className="text-2xl font-medium text-gray-900">Mesa {selTableObj.table_number}</div>
          <div className="text-sm text-gray-500">Capacidad <span className="text-gray-900 font-medium">{selTableObj.capacity} personas</span></div>
          <div className="text-sm text-gray-500">Mesero <span className="text-gray-900 font-medium">{waiterName(selTableObj.waiter_id) ?? 'Sin asignar'}</span></div>
          <div className="text-sm text-gray-500">Estado <span className={selTableObj.status === 'Ocupada' ? 'text-rose-600 font-medium' : 'text-emerald-600 font-medium'}>{selTableObj.status}</span></div>
        </div>
      )}

      {!editing && unplaced.length > 0 && (
        <p className="text-sm text-gray-500">{unplaced.length} {unplaced.length === 1 ? 'mesa aún no está' : 'mesas aún no están'} en el plano: {unplaced.map(t => t.table_number).join(', ')}. Usa «Editar plano» para ubicarlas.</p>
      )}

      {detailTable && (() => {
        const t = tables.find(x => x.id === detailTable);
        const money = (n: any) => '$' + Number(n || 0).toLocaleString('es-CL');
        return (
          <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setDetailTable(null)}>
            <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                <div>
                  <h3 className="text-xl font-medium text-gray-900">Mesa {t?.table_number}</h3>
                  <p className="text-sm text-gray-500">{waiterName(t?.waiter_id ?? null) ? 'Mesero ' + waiterName(t?.waiter_id ?? null) : 'Sin mesero asignado'} · {comensales[detailTable] ?? 0} de {t?.capacity} lugares ocupados</p>
                </div>
                <button className={btn} onClick={() => setDetailTable(null)}><X size={14} /></button>
              </div>
              <div className="p-6 overflow-y-auto space-y-4">
                {detailLoading && <div className="h-24 bg-gray-50 rounded-2xl animate-pulse" />}
                {!detailLoading && detail && detail.length === 0 && <p className="text-sm text-gray-500">Esta mesa no tiene un pedido abierto.</p>}
                {detail?.map(o => (
                  <div key={o.id} className="space-y-3">
                    {[...(o.order_batches || [])].filter((b: any) => b.status !== 'CREADO').sort((a: any, b: any) => a.batch_number - b.batch_number).map((b: any, bi: number) => (
                      <div key={b.id} className="border border-gray-100 rounded-2xl overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-2 bg-gray-50 text-sm">
                          <span className="font-medium text-gray-900">Envío #{bi + 1} · {new Date(b.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          <span className="text-gray-500">{b.status === 'SERVIDO' ? 'Entregado' : b.status}</span>
                        </div>
                        <ul className="divide-y divide-gray-100">
                          {(b.order_items || []).map((it: any) => (
                            <li key={it.id} className={`px-4 py-2 flex items-start justify-between gap-4 text-sm ${it.status === 'cancelado' ? 'opacity-60 line-through decoration-red-500' : ''}`}>
                              <div>
                                <span className="text-gray-900">{it.quantity}× {it.menu_items?.name ?? 'Producto'}</span>{it.status === 'cancelado' && <span className="ml-2 text-[10px] font-bold text-red-600 no-underline">CANCELADO</span>}
                                {it.guest_name && <span className="text-gray-400"> · {it.guest_name}</span>}
                                {it.notes && <div className="text-xs text-gray-500">{it.notes}</div>}
                              </div>
                              <span className="text-gray-700">{money((it.unit_price ?? it.price) * it.quantity)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    <div className="flex justify-between text-base font-medium text-gray-900 px-1"><span>Total de la cuenta</span><span>{money(o.total_amount)}</span></div>
                  </div>
                ))}
              </div>
              <div className="px-6 py-3 border-t border-gray-100 text-xs text-gray-400">Para cambiar estados o cobrar, abre Pedidos.</div>
            </div>
          </div>
        );
      })()}

      {confirmDel && (
        <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setConfirmDel(null)}>
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full space-y-5" onClick={e => e.stopPropagation()}>
            <h3 className="text-xl font-medium text-gray-900">{confirmDel.startsWith('t:') ? '¿Quitar esta mesa del plano?' : '¿Eliminar este elemento del plano?'}</h3>
            <p className="text-sm text-gray-500">{confirmDel.startsWith('t:') ? 'La mesa no se borra: solo deja de aparecer en el dibujo y podrás ubicarla de nuevo cuando quieras.' : 'Se quita del dibujo. Puedes volver a añadirlo cuando quieras.'}</p>
            <div className="flex gap-3 justify-end">
              <button className={btn} onClick={() => setConfirmDel(null)}>Cancelar</button>
              <button className="px-4 py-2 rounded-lg text-sm font-medium bg-rose-600 text-white" onClick={() => { if (confirmDel.startsWith('t:')) removeTableFromPlan(confirmDel.slice(2)); else { setLayout(p => ({ ...p, items: p.items.filter(i => i.id !== confirmDel) })); setSelItem(null); } setConfirmDel(null); }}>{confirmDel.startsWith('t:') ? 'Quitar' : 'Eliminar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FloorPlan;

// Versión autónoma: carga las mesas y su estado en vivo (para usarla desde Pedidos)
export const FloorPlanLive: React.FC<{ restaurantId: string; restaurantName?: string; onExit: () => void; onOpenTable: (tableId: string) => void }> = ({ restaurantId, restaurantName, onExit, onOpenTable }) => {
  const [tables, setTables] = useState<Table[]>([]);
  const [waiters, setWaiters] = useState<{ id: string; nickname: string }[]>([]);
  const [ready, setReady] = useState(false);
  const cargar = async () => {
    const db = supabase as any;
    const [{ data: ts }, { data: ords }, { data: ws }] = await Promise.all([
      db.from('tables').select('*').eq('restaurant_id', restaurantId),
      db.from('orders').select('table_id').eq('restaurant_id', restaurantId).in('status', ['ABIERTO', 'SOLICITADO']),
      db.from('waiters').select('id, nickname').eq('restaurant_id', restaurantId),
    ]);
    const ocupadas = new Set((ords || []).map((o: any) => o.table_id));
    setTables((ts || []).map((t: any) => ({ ...t, status: ocupadas.has(t.id) ? 'Ocupada' : 'Libre' })));
    setWaiters(ws || []);
    setReady(true);
  };
  useEffect(() => {
    cargar();
    const ch = supabase.channel('plan-live-' + restaurantId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` }, () => cargar())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables', filter: `restaurant_id=eq.${restaurantId}` }, () => cargar())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [restaurantId]);
  if (!ready) return <PlanSkeleton />;
  return <FloorPlan restaurantId={restaurantId} restaurantName={restaurantName} tables={tables} waiterName={id => waiters.find(w => w.id === id)?.nickname ?? null} onExit={onExit} onOpenTable={onOpenTable} />;
};
