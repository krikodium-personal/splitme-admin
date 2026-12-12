/** Países (ISO 3166-1 alfa-2) con su nombre en español, generados con Intl. */
const nombres = new Intl.DisplayNames(['es'], { type: 'region' });
const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
// Códigos reservados o que no son países.
const EXCLUIR = new Set(['AA', 'QM', 'QN', 'QO', 'QP', 'QQ', 'QR', 'QS', 'QT', 'QU', 'QV', 'QW', 'QX', 'QY', 'QZ', 'XA', 'XB', 'XK', 'ZZ', 'EU', 'EZ', 'UN', 'UK', 'EA', 'IC', 'CP', 'DG', 'TA', 'AC', 'CQ',
  // Códigos de países que ya no existen.
  'AN', 'BU', 'CS', 'DD', 'FX', 'NT', 'SU', 'TP', 'YD', 'YU', 'ZR']);

export const PAISES: { code: string; nombre: string }[] = (() => {
  const out: { code: string; nombre: string }[] = [];
  for (const a of LETRAS) for (const b of LETRAS) {
    const code = a + b;
    if (EXCLUIR.has(code) || code.startsWith('X')) continue;
    let n: string | undefined;
    try { n = nombres.of(code); } catch { n = undefined; }
    if (n && n !== code && !/desconocid/i.test(n) && !out.some(p => p.nombre === n)) out.push({ code, nombre: n });
  }
  return out.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
})();

export const nombrePais = (code: string) => PAISES.find(p => p.code === code)?.nombre || code;
export const codigoPais = (nombre: string) => PAISES.find(p => p.nombre === nombre)?.code || null;
/** Moneda de cobro de Gustati según el país de la empresa. */
export const monedaDePais = (code: string | null | undefined) => (String(code || 'AR').toUpperCase() === 'AR' ? 'ARS' : 'USD');
