// Provincias de Argentina (códigos oficiales INDEC) y localidades por provincia desde Georef (datos.gob.ar).
export const PROVINCIAS: { id: string; nombre: string }[] = [
  { id: '02', nombre: 'Ciudad Autónoma de Buenos Aires' },
  { id: '06', nombre: 'Buenos Aires' },
  { id: '10', nombre: 'Catamarca' },
  { id: '22', nombre: 'Chaco' },
  { id: '26', nombre: 'Chubut' },
  { id: '14', nombre: 'Córdoba' },
  { id: '18', nombre: 'Corrientes' },
  { id: '30', nombre: 'Entre Ríos' },
  { id: '34', nombre: 'Formosa' },
  { id: '38', nombre: 'Jujuy' },
  { id: '42', nombre: 'La Pampa' },
  { id: '46', nombre: 'La Rioja' },
  { id: '50', nombre: 'Mendoza' },
  { id: '54', nombre: 'Misiones' },
  { id: '58', nombre: 'Neuquén' },
  { id: '62', nombre: 'Río Negro' },
  { id: '66', nombre: 'Salta' },
  { id: '70', nombre: 'San Juan' },
  { id: '74', nombre: 'San Luis' },
  { id: '78', nombre: 'Santa Cruz' },
  { id: '82', nombre: 'Santa Fe' },
  { id: '86', nombre: 'Santiago del Estero' },
  { id: '94', nombre: 'Tierra del Fuego, Antártida e Islas del Atlántico Sur' },
  { id: '90', nombre: 'Tucumán' },
];

export const provinciaId = (nombre: string) => PROVINCIAS.find(p => p.nombre === nombre)?.id || null;

const cache = new Map<string, string[]>();

/** Localidades de una provincia (ordenadas, sin repetir). Lanza error si Georef no responde. */
export const cargarLocalidades = async (idProvincia: string): Promise<string[]> => {
  const hit = cache.get(idProvincia);
  if (hit) return hit;
  const r = await fetch(`https://apis.datos.gob.ar/georef/api/localidades?provincia=${idProvincia}&campos=nombre&orden=nombre&max=5000`);
  if (!r.ok) throw new Error(`Georef ${r.status}`);
  const d = await r.json();
  const nombres: string[] = Array.from(new Set<string>((d.localidades || []).map((l: { nombre: string }) => l.nombre)));
  cache.set(idProvincia, nombres);
  return nombres;
};

// ── Códigos postales ──
// Fuente: GeoNames (https://www.geonames.org, CC BY 4.0), archivos por provincia en /cp/<id>.json.
// Son códigos de 4 dígitos (formato clásico) y la cobertura no es total: sirven de sugerencia, no de verdad oficial.
export type CodigoPostal = { cp: string; lugar: string };
const cacheCP = new Map<string, CodigoPostal[]>();

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export const cargarCodigosPostales = async (idProvincia: string): Promise<CodigoPostal[]> => {
  const hit = cacheCP.get(idProvincia);
  if (hit) return hit;
  const r = await fetch(`${import.meta.env.BASE_URL}cp/${idProvincia}.json`);
  if (!r.ok) throw new Error(`cp ${r.status}`);
  const filas: [string, string][] = await r.json();
  const lista = filas.map(([cp, lugar]) => ({ cp, lugar }));
  cacheCP.set(idProvincia, lista);
  return lista;
};

/** Códigos que corresponden a la localidad: nombre igual, o nombrada dentro del paréntesis («Las Playas (Villa María-…)»). */
export const codigosDeLocalidad = (todos: CodigoPostal[], localidad: string): CodigoPostal[] => {
  const loc = sinTildes(localidad);
  if (!loc) return [];
  return todos.filter(({ lugar }) => {
    const l = sinTildes(lugar);
    const base = l.replace(/\s*\(.*$/, '').trim();
    const dentro = (l.match(/\(([^)]*)\)/)?.[1] || '').split(/[-,/]/).map(x => x.trim());
    return base === loc || dentro.includes(loc);
  });
};
