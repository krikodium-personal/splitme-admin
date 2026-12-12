import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import '../pages/dashboard.css';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const MAX_VISIBLE = 150;

type Props = {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  /** Permite usar un texto que no está en la lista (por si la lista no trae el lugar). */
  allowCustom?: boolean;
  /** Texto secundario por opción (se muestra al lado y también se puede buscar). */
  detalle?: Record<string, string>;
  /** Opciones sugeridas: se muestran solas mientras no se escribe nada. */
  sugeridas?: string[];
  /** Ancho mínimo de la lista (para campos angostos) y alineación a la derecha. */
  menuMinWidth?: number;
  /** Estilo del contenedor (ancho dentro de la grilla). */
  style?: React.CSSProperties;
};

/** Lista desplegable con buscador integrado: se abre al tocarla y se filtra al escribir. */
const SearchSelect: React.FC<Props> = ({ label, value, options, onChange, placeholder, disabled, loading, allowCustom, detalle, sugeridas, menuMinWidth, style }) => {
  const uid = useId();
  const listId = `${uid}-lista`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const filtradas = useMemo(() => {
    const q = norm(query);
    if (!q) return sugeridas && sugeridas.length ? sugeridas : options;
    const empieza: string[] = [], contiene: string[] = [];
    options.forEach(o => { const n = norm(o + ' ' + (detalle?.[o] ?? '')); if (n.startsWith(q)) empieza.push(o); else if (n.includes(q)) contiene.push(o); });
    return [...empieza, ...contiene];
  }, [options, query, sugeridas, detalle]);
  const visibles = filtradas.slice(0, MAX_VISIBLE);
  const textoNuevo = query.trim();
  const puedeCustom = !!allowCustom && !!textoNuevo && !options.some(o => norm(o) === norm(textoNuevo));
  const items: { valor: string; custom?: boolean }[] = [...visibles.map(v => ({ valor: v })), ...(puedeCustom ? [{ valor: textoNuevo, custom: true }] : [])];

  useEffect(() => { setActive(0); }, [query, open]);
  useEffect(() => { listRef.current?.querySelector('[data-activo="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active, open]);

  const elegir = (v: string) => { onChange(v); setOpen(false); setQuery(''); };
  const abrir = () => { if (!disabled) { setOpen(true); setQuery(''); } };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) abrir(); else setActive(a => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && open) { e.preventDefault(); if (items[active]) elegir(items[active].valor); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); setQuery(''); }
    else if (e.key === 'Tab') { setOpen(false); setQuery(''); }
  };

  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, position: 'relative', ...style }}>
      <span className="gd-muted">{label}</span>
      <div style={{ position: 'relative' }}>
        <input
          className="gd-input"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && items[active] ? `${uid}-op-${active}` : undefined}
          autoComplete="off"
          disabled={disabled}
          placeholder={loading ? 'Cargando…' : placeholder}
          value={open ? query : value}
          onFocus={abrir}
          onClick={abrir}
          onChange={e => { setQuery(e.target.value); setOpen(true); }}
          onBlur={() => { setOpen(false); setQuery(''); }}
          onKeyDown={onKey}
          style={{ paddingRight: 40 }}
        />
        <span aria-hidden="true" style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--gd-muted)', display: 'flex' }}>
          {loading ? <Loader2 size={16} className="animate-spin" /> : <ChevronDown size={16} />}
        </span>
        {open && (
          <ul ref={listRef} id={listId} role="listbox" aria-label={label}
            style={{ position: 'absolute', zIndex: 40, ...(menuMinWidth ? { right: 0, minWidth: menuMinWidth } : { left: 0, right: 0 }), top: 'calc(100% + 4px)', margin: 0, padding: 4, listStyle: 'none', maxHeight: 264, overflowY: 'auto', background: 'var(--gd-surface)', border: '1px solid var(--gd-line)', borderRadius: 8, boxShadow: 'var(--gd-shadow)' }}>
            {items.length === 0 && <li role="presentation" className="gd-muted" style={{ padding: '10px 12px' }}>{loading ? 'Cargando…' : options.length === 0 ? 'No hay opciones disponibles.' : 'Sin resultados.'}</li>}
            {items.map((it, i) => (
              <li key={`${it.custom ? 'c-' : ''}${it.valor}`} id={`${uid}-op-${i}`} role="option" aria-selected={it.valor === value} data-activo={i === active}
                onMouseDown={e => { e.preventDefault(); elegir(it.valor); }} onMouseEnter={() => setActive(i)}
                style={{ padding: '10px 12px', borderRadius: 6, cursor: 'pointer', background: i === active ? 'var(--gd-accent-soft)' : 'transparent', fontWeight: it.valor === value ? 600 : 400 }}>
                {it.custom ? <>Usar «{it.valor}»</> : <>{it.valor}{detalle?.[it.valor] && <span className="gd-muted" style={{ marginLeft: 8, fontWeight: 400 }}>{detalle[it.valor]}</span>}</>}
              </li>
            ))}
            {!query && sugeridas && sugeridas.length > 0 && options.length > sugeridas.length && <li role="presentation" className="gd-muted" style={{ padding: '8px 12px', fontSize: 13 }}>Escribe para buscar en toda la provincia.</li>}
            {filtradas.length > MAX_VISIBLE && <li role="presentation" className="gd-muted" style={{ padding: '8px 12px', fontSize: 13 }}>Hay más resultados: sigue escribiendo para acotar.</li>}
          </ul>
        )}
      </div>
    </label>
  );
};

export default SearchSelect;
