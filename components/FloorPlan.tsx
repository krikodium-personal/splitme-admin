import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Check, X, RotateCw, Trash2, Loader2, Square, Circle, Plus, Minus } from 'lucide-react';
import { supabase } from '../supabase';
import { Table } from '../types';

// Plano del salón: todo se guarda en restaurant_floor_plans.layout (jsonb), en unidades del lienzo.
const W = 1000;
const H = 640;
const GRID = 10;

type Pt = { x: number; y: number };
type ItemType = 'entrada' | 'cocina' | 'barra' | 'columna' | 'escalera' | 'bano' | 'pared';
interface Item { id: string; type: ItemType; x: number; y: number; w: number; h: number; rot: number }
interface Placed { x: number; y: number; shape: 'round' | 'rect' }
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

const snap = (v: number) => Math.round(v / GRID) * GRID;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const uid = () => Math.random().toString(36).slice(2, 9);

interface Props {
  restaurantId: string;
  tables: Table[];
  waiterName: (id: string | null) => string | null;
  restaurantName?: string;
  onExit: () => void;
}

type Drag =
  | { kind: 'item'; id: string; dx: number; dy: number }
  | { kind: 'resize'; id: string }
  | { kind: 'table'; id: string; dx: number; dy: number }
  | { kind: 'vertex'; i: number }
  | null;

const FloorPlan: React.FC<Props> = ({ restaurantId, tables, waiterName, restaurantName, onExit }) => {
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

  if (loading) return <div className="h-96 bg-white rounded-3xl animate-pulse border border-gray-100" />;

  const tableNode = (t: Table) => {
    const pl = layout.tables[t.id];
    if (!pl) return null;
    const occ = t.status === 'Ocupada';
    const isSel = selTable === t.id;
    const common = {
      fill: occ ? '#c2561a' : '#ffffff',
      stroke: isSel ? '#3b2820' : occ ? '#c2561a' : '#dc6e2d',
      strokeWidth: isSel ? 4 : 2.5,
    };
    return (
      <g key={t.id} transform={`translate(${pl.x} ${pl.y})`} style={{ cursor: editing ? 'grab' : 'pointer' }}
        onPointerDown={e => { setSelTable(t.id); setSelItem(null); startDrag(e, { kind: 'table', id: t.id, dx: toSvg(e).x - pl.x, dy: toSvg(e).y - pl.y }); }}>
        {pl.shape === 'round' ? <circle r={30} {...common} /> : <rect x={-45} y={-28} width={90} height={56} rx={10} {...common} />}
        <text textAnchor="middle" dy="0.35em" fontSize={20} fontWeight={700} fill={occ ? '#fff' : '#3b2820'} style={{ pointerEvents: 'none' }}>{t.table_number}</text>
        <text textAnchor="middle" y={pl.shape === 'round' ? 46 : 44} fontSize={12} fill="#7a6a5f" style={{ pointerEvents: 'none' }}>{t.capacity}p</text>
      </g>
    );
  };

  const btn = 'px-3 py-2 rounded-lg text-xs font-medium border border-gray-200 bg-white hover:bg-gray-50 text-gray-700';

  return (
    <div className="fixed inset-0 z-[60] bg-gray-50 overflow-y-auto p-4 md:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-medium text-gray-900">Plano del salón{restaurantName ? <span className="text-gray-400"> · {restaurantName}</span> : null}</h1>
        <button onClick={() => { if (editing) cancel(); onExit(); }} className={btn + ' flex items-center gap-1'}><X size={14} /> Salir del plano</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!editing ? (
          <button onClick={() => setEditing(true)} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium"><Pencil size={16} /> Editar plano</button>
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
          {(selected || (selTable && layout.tables[selTable])) && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
              <span className="text-xs text-gray-500 mr-1">Selección:</span>
              {selected && <>
                <button className={btn + ' flex items-center gap-1'} onClick={() => rotateSel(90)}><RotateCw size={14} /> Girar 90°</button>
                <button className={btn} onClick={() => rotateSel(-15)}>↺ 15°</button>
                <button className={btn} onClick={() => rotateSel(15)}>↻ 15°</button>
                <button className={btn + ' flex items-center gap-1 text-rose-600'} onClick={() => setConfirmDel(selected.id)}><Trash2 size={14} /> Eliminar</button>
              </>}
              {selTable && layout.tables[selTable] && <>
                <button className={btn + ' flex items-center gap-1'} onClick={() => setLayout(p => ({ ...p, tables: { ...p.tables, [selTable]: { ...p.tables[selTable], shape: 'round' } } }))}><Circle size={14} /> Redonda</button>
                <button className={btn + ' flex items-center gap-1'} onClick={() => setLayout(p => ({ ...p, tables: { ...p.tables, [selTable]: { ...p.tables[selTable], shape: 'rect' } } }))}><Square size={14} /> Rectangular</button>
                <button className={btn + ' flex items-center gap-1'} onClick={() => removeTableFromPlan(selTable)}><Minus size={14} /> Quitar del plano</button>
              </>}
            </div>
          )}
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

      {!editing && selTableObj && layout.tables[selTableObj.id] && (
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

      {confirmDel && (
        <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setConfirmDel(null)}>
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full space-y-5" onClick={e => e.stopPropagation()}>
            <h3 className="text-xl font-medium text-gray-900">¿Eliminar este elemento del plano?</h3>
            <p className="text-sm text-gray-500">Se quita del dibujo. Puedes volver a añadirlo cuando quieras.</p>
            <div className="flex gap-3 justify-end">
              <button className={btn} onClick={() => setConfirmDel(null)}>Cancelar</button>
              <button className="px-4 py-2 rounded-lg text-sm font-medium bg-rose-600 text-white" onClick={() => { setLayout(p => ({ ...p, items: p.items.filter(i => i.id !== confirmDel) })); setSelItem(null); setConfirmDel(null); }}>Eliminar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FloorPlan;
