// CUIT argentino: 11 dígitos «NN-NNNNNNNN-N». El último es un verificador módulo 11 (pesos 5,4,3,2,7,6,5,4,3,2).
// Prefijos: 20/23/24/25/26/27 personas humanas y 30/33/34 personas jurídicas.
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
const PREFIJOS = ['20', '23', '24', '25', '26', '27', '30', '33', '34'];

/** Deja solo dígitos (máximo 11). */
export const soloDigitosCuit = (v: string) => (v || '').replace(/\D/g, '').slice(0, 11);

/** Formatea mientras se escribe: 30-12345678-9. */
export const formatearCuit = (v: string) => {
  const d = soloDigitosCuit(v);
  if (d.length <= 2) return d;
  if (d.length <= 10) return `${d.slice(0, 2)}-${d.slice(2)}`;
  return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
};

/** Devuelve null si el CUIT es válido (o está vacío); si no, el motivo en español. */
export const errorCuit = (v: string): string | null => {
  const d = soloDigitosCuit(v);
  if (!d) return null;
  if (d.length !== 11) return 'El CUIT tiene 11 dígitos (formato 30-12345678-9).';
  if (!PREFIJOS.includes(d.slice(0, 2))) return 'El CUIT debe empezar con 20, 23, 24, 25, 26, 27, 30, 33 o 34.';
  const suma = PESOS.reduce((s, p, i) => s + p * Number(d[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10 || dv !== Number(d[10])) return 'El dígito verificador no coincide: revisa el número.';
  return null;
};
