
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabase';
import { Plus, Search, AlertTriangle, ArrowUpRight } from 'lucide-react';
import { Chain, MENU_MODES } from '../types';
import NewRestaurantModal from '../components/NewRestaurantModal';
import PlatformFeePanel from '../components/PlatformFeePanel';
import './dashboard.css';

const SuperAdminPage: React.FC = () => {
  const navigate = useNavigate();
  const [restaurants, setRestaurants] = useState<(Chain & { locales: { id: string }[] })[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchRestaurants();
  }, []);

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
    } catch (err: any) {
      setError(err.message || "No se pudieron cargar los restaurantes.");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenNew = () => setShowModal(true);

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
          <h1 className="gd-title">Panel Global</h1>
          <p className="gd-muted">Control maestro de la red Gustati.app</p>
        </div>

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
      </header>

      <section className="gd-card" aria-label="Resumen de la plataforma">
        <dl className="gd-strip">
          <div>
            <dt>Restaurantes</dt>
            <dd className="gd-display">{loading ? '-' : restaurants.length}</dd>
          </div>
          <div>
            <dt>Locales</dt>
            <dd className="gd-display">{loading ? '-' : totalLocales}</dd>
          </div>
          <div>
            <dt>Versión de la plataforma</dt>
            <dd className="gd-display">v1.4.2</dd>
          </div>
        </dl>
      </section>

      <PlatformFeePanel
        chainId={null}
        editable
        title="Tramos globales de comisión"
        subtitle="Valen para todos los restaurantes, salvo los que tengan un acuerdo propio (se define en la ficha de cada restaurante). Todos los locales de un restaurante usan la misma comisión. Liquidación aparte; no se descuenta en MP."
      />

      {error && (
        <div className="gd-banner" role="alert">
          <AlertTriangle size={20} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="gd-btn" onClick={fetchRestaurants}>Reintentar</button>
        </div>
      )}

      <section aria-labelledby="gd-restaurantes" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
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
              <li key={rest.id} className="gd-rest" onClick={() => handleCardClick(rest.id)}>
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
      </section>
    </div>
  );
};

export default SuperAdminPage;
