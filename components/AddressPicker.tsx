import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Loader2 } from 'lucide-react';

// Dirección con sugerencias de Google y vista previa en el mapa. Si no hay clave o Google no responde,
// queda un campo de texto común (la dirección se puede escribir igual).
export interface AddressValue { address: string; lat: number | null; lng: number | null; placeId: string | null; }

const KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY;
let cargando: Promise<any> | null = null;
const cargarGoogle = (): Promise<any> => {
  if (!KEY) return Promise.reject(new Error('sin clave'));
  const w = window as any;
  if (w.google?.maps?.importLibrary) return Promise.resolve(w.google);
  if (!cargando) {
    cargando = new Promise((resolve, reject) => {
      // Con loading=async, importLibrary recién existe cuando Google avisa por el callback (no en onload)
      w.__gmapsListo = () => resolve(w.google);
      // Google avisa por acá cuando rechaza la clave (p. ej. desde un dominio no autorizado)
      w.gm_authFailure = () => window.dispatchEvent(new Event('gmaps-auth-fail'));
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${KEY}&v=weekly&loading=async&language=es&callback=__gmapsListo`;
      s.async = true;
      s.onerror = () => { cargando = null; reject(new Error('No se pudo cargar Google Maps')); };
      document.head.appendChild(s);
    });
  }
  return cargando;
};

interface Props {
  value: AddressValue;
  onChange: (v: AddressValue) => void;
  inputClassName: string;
  /** Centro de referencia para ordenar por cercanía (p. ej. otro local del restaurante). Por defecto, Buenos Aires. */
  bias?: { lat: number; lng: number };
  /** Países permitidos (códigos ISO de 2 letras). Por defecto, Argentina. */
  countries?: string[];
}
const CENTRO_POR_DEFECTO = { lat: -34.6037, lng: -58.3816 };
interface Sugerencia { texto: string; pred: any; }

const AddressPicker: React.FC<Props> = ({ value, onChange, inputClassName, bias, countries = ['ar'] }) => {
  const [lib, setLib] = useState<{ places: any; maps: any; marker: any } | null>(null);
  const [fallo, setFallo] = useState(false);
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const mapaRef = useRef<HTMLDivElement>(null);
  const mapa = useRef<any>(null);
  const pin = useRef<any>(null);
  const sesion = useRef<any>(null);
  const timer = useRef<number>();
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    const alFallar = () => setFallo(true);
    window.addEventListener('gmaps-auth-fail', alFallar);
    return () => window.removeEventListener('gmaps-auth-fail', alFallar);
  }, []);

  useEffect(() => {
    let vivo = true;
    cargarGoogle()
      .then(async g => {
        const [places, maps, marker] = await Promise.all([g.maps.importLibrary('places'), g.maps.importLibrary('maps'), g.maps.importLibrary('marker')]);
        if (vivo) setLib({ places, maps, marker });
      })
      .catch(() => vivo && setFallo(true));
    return () => { vivo = false; };
  }, []);

  // Mapa con el punto elegido; el pin se puede arrastrar para afinar la ubicación
  useEffect(() => {
    if (!lib || value.lat == null || value.lng == null || !mapaRef.current) return;
    const pos = { lat: value.lat, lng: value.lng };
    if (!mapa.current || mapa.current.getDiv() !== mapaRef.current) {
      mapa.current = new lib.maps.Map(mapaRef.current, { center: pos, zoom: 17, mapId: 'DEMO_MAP_ID', disableDefaultUI: true, zoomControl: true, gestureHandling: 'cooperative' });
      pin.current = new lib.marker.AdvancedMarkerElement({ map: mapa.current, position: pos, gmpDraggable: true });
      pin.current.addListener('dragend', () => {
        const p = pin.current.position;
        const lat = typeof p.lat === 'function' ? p.lat() : p.lat;
        const lng = typeof p.lng === 'function' ? p.lng() : p.lng;
        onChange({ ...valueRef.current, lat, lng });
      });
    } else {
      mapa.current.setCenter(pos);
      pin.current.position = pos;
    }
  }, [lib, value.lat, value.lng]);

  const buscar = (texto: string) => {
    window.clearTimeout(timer.current);
    if (!lib || texto.trim().length < 3) { setSugerencias([]); return; }
    timer.current = window.setTimeout(async () => {
      setBuscando(true);
      try {
        sesion.current ||= new lib.places.AutocompleteSessionToken();
        const { suggestions } = await lib.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: texto, sessionToken: sesion.current, language: 'es',
          includedRegionCodes: countries,
          origin: bias || CENTRO_POR_DEFECTO,
          locationBias: { center: bias || CENTRO_POR_DEFECTO, radius: 50000 },
        });
        setSugerencias((suggestions || []).filter((x: any) => x.placePrediction).slice(0, 5).map((x: any) => ({ texto: x.placePrediction.text.toString(), pred: x.placePrediction })));
        setAbierto(true);
      } catch { setFallo(true); setSugerencias([]); }
      finally { setBuscando(false); }
    }, 250);
  };

  const elegir = async (s: Sugerencia) => {
    setAbierto(false); setSugerencias([]);
    try {
      const place = s.pred.toPlace();
      await place.fetchFields({ fields: ['formattedAddress', 'location', 'id'] });
      sesion.current = null;
      onChange({ address: place.formattedAddress || s.texto, lat: place.location.lat(), lng: place.location.lng(), placeId: place.id || null });
    } catch { onChange({ ...value, address: s.texto }); }
  };

  const escribir = (texto: string) => {
    // Si se edita el texto, la ubicación anterior ya no corresponde
    onChange({ address: texto, lat: null, lng: null, placeId: null });
    if (mapa.current) { mapa.current = null; pin.current = null; }
    buscar(texto);
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <svg viewBox="0 0 24 24" width="20" height="20" className="absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true">
          <path fill="#EA4335" d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z" />
          <circle cx="12" cy="9" r="2.6" fill="#fff" />
        </svg>
        <input
          required type="text" autoComplete="off" className={inputClassName} placeholder="Busca la dirección en Google Maps"
          value={value.address} onChange={e => escribir(e.target.value)}
          onFocus={() => sugerencias.length && setAbierto(true)} onBlur={() => window.setTimeout(() => setAbierto(false), 150)}
        />
        {buscando && <Loader2 size={16} className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-gray-400" />}
        {abierto && sugerencias.length > 0 && (
          <ul className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border border-gray-100 rounded-2xl shadow-xl overflow-hidden">
            {sugerencias.map((s, i) => (
              <li key={i}>
                <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => elegir(s)} className="w-full text-left px-4 py-3 text-sm font-medium text-gray-800 hover:bg-indigo-50 flex items-start gap-2">
                  <MapPin size={14} className="text-gray-400 mt-0.5 shrink-0" /> <span>{s.texto}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {value.lat != null && value.lng != null && lib && !fallo && (
        <div>
          <div ref={mapaRef} className="w-full h-48 rounded-2xl overflow-hidden border border-gray-100" />
          <p className="text-[10px] text-gray-400 font-medium mt-1 ml-1">Arrastra el punto si necesitas afinar la ubicación.</p>
        </div>
      )}
      {!fallo && value.lat == null && <p className="text-[11px] text-gray-400 font-medium ml-1">Al escribir, la dirección se busca en Google Maps y verás la ubicación en un mapa.</p>}
      {fallo && <p className="text-[10px] text-amber-600 font-bold ml-1">La búsqueda de Google no está disponible; puedes escribir la dirección igual.</p>}
    </div>
  );
};

export default AddressPicker;
