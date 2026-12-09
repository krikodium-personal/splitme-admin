
import React, { useState, useEffect } from 'react';
import { supabase } from '../supabase';
import { Calendar, ChevronDown } from 'lucide-react';
import './dashboard.css';
import { CURRENT_RESTAURANT } from '../types';

type PeriodMode = 'currentMonth' | 'month' | 'year';

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
];

const DashboardPage: React.FC = () => {
  const now = new Date();
  const [stats, setStats] = useState({ dishes: 0, orders: 0, sales: 0, historicalSales: 0 });
  const [loading, setLoading] = useState(true);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('currentMonth');
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth());
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [availableYears, setAvailableYears] = useState<number[]>([now.getFullYear()]);
  const [availableMonthsByYear, setAvailableMonthsByYear] = useState<Record<number, Set<number>>>({});
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [popularDishes, setPopularDishes] = useState<Array<{menu_item_id: string, name: string, total_quantity: number}>>([]);
  const [popularDishesLoading, setPopularDishesLoading] = useState(true);
  const [averageServiceTime, setAverageServiceTime] = useState<number | null>(null);
  const [serviceTimeLoading, setServiceTimeLoading] = useState(true);
  const [occupancyLoading, setOccupancyLoading] = useState(true);
  const [tables, setTables] = useState<Array<{ id: string; table_number: string }>>([]);
  const [occupiedTableIds, setOccupiedTableIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetchStats();
    fetchPopularDishes();
    fetchAverageServiceTime();
  }, [periodMode, selectedMonth, selectedYear]);

  useEffect(() => {
    fetchTableOccupancy();

    const restaurantId = CURRENT_RESTAURANT?.id;
    if (!restaurantId) return;

    const channel = supabase
      .channel('dashboard-occupancy')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` }, () => {
        fetchTableOccupancy();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` }, () => {
        fetchTableOccupancy();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [CURRENT_RESTAURANT?.id]);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(value).replace('CLP', '$').trim();
  };

  const getPeriodRange = () => {
    const current = new Date();

    if (periodMode === 'year') {
      return {
        start: new Date(selectedYear, 0, 1),
        end: new Date(selectedYear + 1, 0, 1)
      };
    }

    const year = periodMode === 'currentMonth' ? current.getFullYear() : selectedYear;
    const month = periodMode === 'currentMonth' ? current.getMonth() : selectedMonth;

    return {
      start: new Date(year, month, 1),
      end: new Date(year, month + 1, 1)
    };
  };

  const getPeriodLabel = () => {
    if (periodMode === 'currentMonth') return 'Mes actual';
    if (periodMode === 'month') return `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;
    return `${selectedYear}`;
  };

  const isWithinPeriod = (dateValue: string) => {
    const { start, end } = getPeriodRange();
    const date = new Date(dateValue);
    return date >= start && date < end;
  };

  const calculatePaidSales = (orders: any[], payments: any[]) => {
    const paymentsByOrder = payments.reduce((acc: Record<string, number>, payment: any) => {
      const orderId = payment.order_id;
      if (!orderId) return acc;

      const amount = Number(payment.amount) || Number(payment.total_amount) || 0;
      acc[orderId] = (acc[orderId] || 0) + amount;
      return acc;
    }, {});

    return orders.reduce((total, order) => {
      const paidByOrder = paymentsByOrder[order.id] || 0;
      if (paidByOrder > 0) return total + paidByOrder;

      const normalizedStatus = String(order.status || '').toUpperCase();
      const isPaidOrder = normalizedStatus === 'PAGADO' || normalizedStatus === 'CERRADO';
      return isPaidOrder ? total + (Number(order.total_amount) || 0) : total;
    }, 0);
  };

  const isMissingRpcError = (error: any) =>
    error?.code === 'PGRST202' || error?.message?.includes('Could not find the function');

  const fetchArchivedOrders = async (restaurantId: string) => {
    const { data: myRpcData, error: myRpcError } = await supabase.rpc('admin_get_my_orders_archive');
    if (!myRpcError) return myRpcData || [];
    if (!isMissingRpcError(myRpcError)) throw myRpcError;

    const { data: rpcData, error: rpcError } = await supabase.rpc('admin_get_orders_archive', {
      p_restaurant_id: restaurantId
    });
    if (!rpcError) return rpcData || [];
    if (!isMissingRpcError(rpcError)) throw rpcError;

    const { data, error } = await supabase
      .from('orders_archive')
      .select('*')
      .eq('restaurant_id', restaurantId);
    if (error) throw error;
    return data || [];
  };

  const fetchArchivedPayments = async (restaurantId: string, orderIds: string[]) => {
    if (orderIds.length === 0) return [];

    const { data: myRpcData, error: myRpcError } = await supabase.rpc('admin_get_my_payments_archive');
    if (!myRpcError) return (myRpcData || []).filter((payment: any) => orderIds.includes(payment.order_id));
    if (!isMissingRpcError(myRpcError)) throw myRpcError;

    const { data: rpcData, error: rpcError } = await supabase.rpc('admin_get_payments_archive', {
      p_restaurant_id: restaurantId
    });
    if (!rpcError) return (rpcData || []).filter((payment: any) => orderIds.includes(payment.order_id));
    if (!isMissingRpcError(rpcError)) throw rpcError;

    const { data, error } = await supabase
      .from('payments_archive')
      .select('order_id, amount')
      .in('order_id', orderIds);
    if (error) throw error;
    return data || [];
  };

  const fetchArchivedBatches = async (restaurantId: string, orderIds: string[]) => {
    if (orderIds.length === 0) return [];

    const { data: myRpcData, error: myRpcError } = await supabase.rpc('admin_get_my_order_batches_archive');
    if (!myRpcError) return (myRpcData || []).filter((batch: any) => orderIds.includes(batch.order_id));
    if (!isMissingRpcError(myRpcError)) throw myRpcError;

    const { data: rpcData, error: rpcError } = await supabase.rpc('admin_get_order_batches_archive', {
      p_restaurant_id: restaurantId
    });
    if (!rpcError) return (rpcData || []).filter((batch: any) => orderIds.includes(batch.order_id));
    if (!isMissingRpcError(rpcError)) throw rpcError;

    const { data, error } = await supabase
      .from('order_batches_archive')
      .select('*')
      .in('order_id', orderIds);
    if (error) throw error;
    return data || [];
  };

  const fetchArchivedItems = async (restaurantId: string, batchIds: string[]) => {
    if (batchIds.length === 0) return [];

    const { data: myRpcData, error: myRpcError } = await supabase.rpc('admin_get_my_order_items_archive');
    if (!myRpcError) return (myRpcData || []).filter((item: any) => batchIds.includes(item.batch_id));
    if (!isMissingRpcError(myRpcError)) throw myRpcError;

    const { data: rpcData, error: rpcError } = await supabase.rpc('admin_get_order_items_archive', {
      p_restaurant_id: restaurantId
    });
    if (!rpcError) return (rpcData || []).filter((item: any) => batchIds.includes(item.batch_id));
    if (!isMissingRpcError(rpcError)) throw rpcError;

    const { data, error } = await supabase
      .from('order_items_archive')
      .select('*')
      .in('batch_id', batchIds);
    if (error) throw error;
    return data || [];
  };

  const fetchAvailableYears = async () => {
    const restaurantId = CURRENT_RESTAURANT?.id;
    if (!restaurantId) return;

    try {
      const { data: activeOrders, error: activeOrdersError } = await supabase
        .from('orders')
        .select('created_at')
        .eq('restaurant_id', restaurantId);

      if (activeOrdersError) throw activeOrdersError;

      const archivedOrders = await fetchArchivedOrders(restaurantId);
      const ordersWithDates = [
        ...(activeOrders || []),
        ...(archivedOrders || [])
      ];
      const monthsByYear: Record<number, Set<number>> = {};

      ordersWithDates.forEach((order: any) => {
        const date = new Date(order.created_at);
        const year = date.getFullYear();
        const month = date.getMonth();
        if (!Number.isFinite(year) || !Number.isFinite(month)) return;

        monthsByYear[year] = monthsByYear[year] || new Set<number>();
        monthsByYear[year].add(month);
      });

      const years = Object.keys(monthsByYear).map(Number);

      const uniqueYears = Array.from(new Set([...years, new Date().getFullYear()]))
        .sort((a, b) => b - a);

      setAvailableYears(uniqueYears);
      setAvailableMonthsByYear(monthsByYear);
      if (!uniqueYears.includes(selectedYear)) {
        setSelectedYear(uniqueYears[0] || new Date().getFullYear());
      }
    } catch (err) {
      console.error('Error al cargar años disponibles:', err);
      setAvailableYears([new Date().getFullYear()]);
    }
  };

  useEffect(() => {
    fetchAvailableYears();
  }, [CURRENT_RESTAURANT?.id]);

  useEffect(() => {
    if (periodMode !== 'month') return;

    const availableMonths = Array.from(availableMonthsByYear[selectedYear] || []);
    if (availableMonths.length === 0 || availableMonths.includes(selectedMonth)) return;

    setSelectedMonth(Math.min(...availableMonths));
  }, [periodMode, selectedMonth, selectedYear, availableMonthsByYear]);

  const fetchStats = async () => {
    const restaurantId = CURRENT_RESTAURANT?.id;
    if (!restaurantId) {
      setLoading(false);
      setStats(prev => ({ ...prev, dishes: 0, orders: 0, sales: 0, historicalSales: 0 }));
      return;
    }

    setLoading(true);
    try {
      // 1. Conteo de platos
      const { count: dishCount } = await supabase
        .from('menu_items')
        .select('*', { count: 'exact', head: true })
        .eq('restaurant_id', restaurantId);

      const { start, end } = getPeriodRange();

      const { data: activeOrdersData, error: activeOrdersError } = await supabase
        .from('orders')
        .select('id, status, total_amount, created_at')
        .eq('restaurant_id', restaurantId);

      if (activeOrdersError) {
        throw activeOrdersError;
      }

      const archivedOrdersData = await fetchArchivedOrders(restaurantId);

      const allOrders = [
        ...(activeOrdersData || []),
        ...(archivedOrdersData || [])
      ];
      const rangeOrders = allOrders.filter((order: any) => {
        const date = new Date(order.created_at);
        return date >= start && date < end;
      });
      const allOrderIds = allOrders.map((order: any) => order.id);

      let activePaymentsData: any[] = [];
      let archivedPaymentsData: any[] = [];

      if (allOrderIds.length > 0) {
        const { data: activePayments, error: activePaymentsError } = await supabase
          .from('payments')
          .select('order_id, amount')
          .in('order_id', allOrderIds);

        if (activePaymentsError) {
          throw activePaymentsError;
        }

        activePaymentsData = activePayments || [];
        archivedPaymentsData = await fetchArchivedPayments(restaurantId, allOrderIds);
      }

      const allPayments = [
        ...activePaymentsData,
        ...archivedPaymentsData
      ];

      const rangeOrderIds = new Set(rangeOrders.map((order: any) => order.id));
      const rangePayments = allPayments.filter((payment: any) => rangeOrderIds.has(payment.order_id));
      const historicalTotal = calculatePaidSales(allOrders, allPayments);
      const rangeSales = calculatePaidSales(rangeOrders, rangePayments);
      const totalOrders = rangeOrders.length;

      setStats({
        dishes: dishCount || 0,
        orders: totalOrders,
        sales: rangeSales,
        historicalSales: historicalTotal
      });
    } catch (err) {
      console.error("Error al cargar estadísticas:", err);
    } finally {
      setLoading(false);
    }
  };

  const getPercentageOfHistorical = () => {
    if (stats.historicalSales === 0) return 0;
    return ((stats.sales / stats.historicalSales) * 100).toFixed(1);
  };

  const fetchPopularDishes = async () => {
    const restaurantId = CURRENT_RESTAURANT?.id;
    if (!restaurantId) {
      setPopularDishes([]);
      setPopularDishesLoading(false);
      return;
    }

    setPopularDishesLoading(true);
    try {
      const { start, end } = getPeriodRange();

      // Obtener IDs de órdenes del restaurante para filtrar items
      let ordersQuery = supabase
        .from('orders')
        .select('id, created_at')
        .eq('restaurant_id', restaurantId);

      ordersQuery = ordersQuery
        .gte('created_at', start.toISOString())
        .lt('created_at', end.toISOString());

      const { data: orders } = await ordersQuery;
      const archivedOrders = (await fetchArchivedOrders(restaurantId))
        .filter((order: any) => isWithinPeriod(order.created_at));

      const orderIds = [...(orders || []).map(o => o.id), ...(archivedOrders || []).map(o => o.id)];

      if (orderIds.length === 0) {
        setPopularDishes([]);
        setPopularDishesLoading(false);
        return;
      }

      // Obtener batches para filtrar items
      const { data: batches } = await supabase
        .from('order_batches')
        .select('id, order_id')
        .in('order_id', orderIds);

      const archivedBatches = await fetchArchivedBatches(restaurantId, orderIds);

      const batchIds = [
        ...(batches || []).map(b => b.id),
        ...(archivedBatches || []).map(b => b.id)
      ];

      if (batchIds.length === 0) {
        setPopularDishes([]);
        setPopularDishesLoading(false);
        return;
      }

      // Obtener items activos
      const { data: activeItems } = await supabase
        .from('order_items')
        .select('menu_item_id, quantity')
        .neq('status', 'cancelado')
        .in('batch_id', batchIds)
        .not('menu_item_id', 'is', null);

      // Obtener items archivados
      const archivedItems = (await fetchArchivedItems(restaurantId, batchIds))
        .filter((item: any) => item.menu_item_id);

      // Combinar todos los items
      const allItems = [
        ...(activeItems || []),
        ...(archivedItems || [])
      ];

      if (allItems.length === 0) {
        setPopularDishes([]);
        setPopularDishesLoading(false);
        return;
      }

      // Agrupar por menu_item_id y sumar cantidades
      const itemCounts: Record<string, number> = {};
      allItems.forEach((item: any) => {
        if (item.menu_item_id) {
          itemCounts[item.menu_item_id] = (itemCounts[item.menu_item_id] || 0) + (item.quantity || 1);
        }
      });

      // Obtener los top 5 menu_item_ids por cantidad
      const topItemIds = Object.entries(itemCounts)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 5)
        .map(([id]) => id);

      if (topItemIds.length === 0) {
        setPopularDishes([]);
        setPopularDishesLoading(false);
        return;
      }

      // Obtener nombres de los platos desde menu_items
      const { data: menuItems } = await supabase
        .from('menu_items')
        .select('id, name')
        .in('id', topItemIds)
        .eq('restaurant_id', restaurantId);

      // Crear el array final con nombres y cantidades
      const popularDishesData = topItemIds
        .map(id => {
          const menuItem = menuItems?.find(mi => mi.id === id);
          return {
            menu_item_id: id,
            name: menuItem?.name || 'Plato desconocido',
            total_quantity: itemCounts[id]
          };
        })
        .filter(item => item.name !== 'Plato desconocido');

      setPopularDishes(popularDishesData);
    } catch (err) {
      console.error('Error al cargar platos populares:', err);
      setPopularDishes([]);
    } finally {
      setPopularDishesLoading(false);
    }
  };

  const fetchAverageServiceTime = async () => {
    const restaurantId = CURRENT_RESTAURANT?.id;
    if (!restaurantId) {
      setServiceTimeLoading(false);
      setAverageServiceTime(null);
      return;
    }

    setServiceTimeLoading(true);
    try {
      const { start, end } = getPeriodRange();

      // Obtener IDs de órdenes del restaurante
      let ordersQuery = supabase
        .from('orders')
        .select('id')
        .eq('restaurant_id', restaurantId);

      ordersQuery = ordersQuery
        .gte('created_at', start.toISOString())
        .lt('created_at', end.toISOString());

      const { data: orders } = await ordersQuery;
      const archivedOrders = (await fetchArchivedOrders(restaurantId))
        .filter((order: any) => isWithinPeriod(order.created_at));

      const orderIds = [...(orders || []).map(o => o.id), ...(archivedOrders || []).map(o => o.id)];

      if (orderIds.length === 0) {
        setAverageServiceTime(null);
        setServiceTimeLoading(false);
        return;
      }

      // Consultar batches servidos
      const { data: activeBatches } = await supabase
        .from('order_batches')
        .select('id, created_at, served_at, status, order_id')
        .eq('status', 'SERVIDO')
        .in('order_id', orderIds);

      const archivedBatches = (await fetchArchivedBatches(restaurantId, orderIds))
        .filter((batch: any) => batch.status === 'SERVIDO');

      // Combinar todos los batches
      const allBatches = [
        ...(activeBatches || []),
        ...(archivedBatches || [])
      ];

      if (allBatches.length === 0) {
        setAverageServiceTime(null);
        setServiceTimeLoading(false);
        return;
      }

      const filteredBatches = allBatches.filter((batch: any) => (
        batch.created_at && isWithinPeriod(batch.created_at)
      ));

      if (filteredBatches.length === 0) {
        setAverageServiceTime(null);
        setServiceTimeLoading(false);
        return;
      }

      // Calcular tiempo de servicio (created_at hasta served_at)
      const serviceTimes = filteredBatches
        .filter((batch: any) => batch.created_at && batch.served_at)
        .map((batch: any) => {
          const created = new Date(batch.created_at).getTime();
          const served = new Date(batch.served_at).getTime();
          return served - created;
        })
        .filter((time: number) => time > 0);

      if (serviceTimes.length === 0) {
        setAverageServiceTime(null);
        setServiceTimeLoading(false);
        return;
      }

      // Calcular promedio en minutos
      const averageMs = serviceTimes.reduce((acc, time) => acc + time, 0) / serviceTimes.length;
      const averageMinutes = Math.round(averageMs / (1000 * 60));
      
      setAverageServiceTime(averageMinutes);
    } catch (err) {
      console.error("Error al calcular tiempo promedio de servicio:", err);
      setAverageServiceTime(null);
    } finally {
      setServiceTimeLoading(false);
    }
  };

  const fetchTableOccupancy = async () => {
    const restaurantId = CURRENT_RESTAURANT?.id;
    if (!restaurantId) {
      setOccupancyLoading(false);
      return;
    }
    setOccupancyLoading(true);
    try {
      const { data: tablesData, error: tablesError } = await supabase
        .from('tables')
        .select('id, table_number')
        .eq('restaurant_id', restaurantId);

      if (tablesError) throw tablesError;

      const { data: openOrders, error: ordersError } = await supabase
        .from('orders')
        .select('table_id')
        .eq('restaurant_id', restaurantId)
        .in('status', ['ABIERTO', 'SOLICITADO']);

      if (ordersError) {
        console.warn('Error al obtener órdenes abiertas (ocupación):', ordersError);
      }

      const occupied = new Set(
        (openOrders || []).map((o: { table_id: string }) => o.table_id).filter(Boolean)
      );

      setTables(tablesData || []);
      setOccupiedTableIds(occupied);
    } catch (err) {
      console.error('Error al cargar ocupación de mesas:', err);
      setTables([]);
      setOccupiedTableIds(new Set());
    } finally {
      setOccupancyLoading(false);
    }
  };

  const formatServiceTime = (minutes: number | null) => {
    if (minutes === null) return 'N/A';
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`;
  };

  const sortedTables = [...tables].sort((a, b) =>
    a.table_number.localeCompare(b.table_number, undefined, { numeric: true, sensitivity: 'base' })
  );
  const maxQuantity = Math.max(1, ...popularDishes.map(d => d.total_quantity));
  const historicalNote = stats.historicalSales > 0
    ? `${getPercentageOfHistorical()}% del total histórico`
    : 'Aún no hay ventas históricas para comparar';

  return (
    <div className="gdash">
      <header className="gd-head">
        <div>
          <h1 className="gd-title">Resumen de operación</h1>
          <p className="gd-muted">Métricas de rendimiento y salud de tu negocio</p>
        </div>

        <div className="gd-period">
          <button
            type="button"
            className="gd-btn"
            aria-haspopup="true"
            aria-expanded={periodMenuOpen}
            onClick={() => setPeriodMenuOpen(open => !open)}
          >
            <Calendar size={16} aria-hidden="true" />
            <span>{getPeriodLabel()}</span>
            <ChevronDown size={16} aria-hidden="true" className="gd-chev" />
          </button>

          {periodMenuOpen && (
            <div className="gd-menu">
              <button
                type="button"
                className="gd-opt"
                aria-pressed={periodMode === 'currentMonth'}
                onClick={() => {
                  setPeriodMode('currentMonth');
                  setSelectedMonth(new Date().getMonth());
                  setSelectedYear(new Date().getFullYear());
                  setPeriodMenuOpen(false);
                }}
              >
                Mes actual
              </button>

              <div className="gd-sub">
                <button
                  type="button"
                  className="gd-opt"
                  aria-pressed={periodMode === 'month'}
                  onClick={() => {
                    const availableMonths = Array.from(availableMonthsByYear[selectedYear] || []);
                    if (availableMonths.length > 0 && !availableMonths.includes(selectedMonth)) {
                      setSelectedMonth(Math.min(...availableMonths));
                    }
                    setPeriodMode('month');
                  }}
                >
                  Elegir un mes
                </button>
                {periodMode === 'month' && (
                  <div className="gd-opts">
                    {MONTH_NAMES.map((month, index) => {
                      const hasSales = availableMonthsByYear[selectedYear]?.has(index) || false;
                      return (
                        <button
                          key={month}
                          type="button"
                          className="gd-opt"
                          disabled={!hasSales}
                          aria-pressed={selectedMonth === index && hasSales}
                          onClick={() => {
                            if (!hasSales) return;
                            setSelectedMonth(index);
                            setPeriodMenuOpen(false);
                          }}
                        >
                          {month}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="gd-sub">
                <button
                  type="button"
                  className="gd-opt"
                  aria-pressed={periodMode === 'year'}
                  onClick={() => setPeriodMode('year')}
                >
                  Elegir un año completo
                </button>
                {periodMode === 'year' && (
                  <div className="gd-opts">
                    {availableYears.map(year => (
                      <button
                        key={year}
                        type="button"
                        className="gd-opt"
                        aria-pressed={selectedYear === year}
                        onClick={() => {
                          setSelectedYear(year);
                          setPeriodMenuOpen(false);
                        }}
                      >
                        {year}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="gd-grid">
        <section className="gd-card gd-s7 gd-hero" aria-labelledby="gd-facturacion">
          <h2 id="gd-facturacion">Facturación pagada</h2>
          {loading ? (
            <div className="gd-skel gd-skel-lg" aria-hidden="true" />
          ) : (
            <div>
              <p className="gd-display">{formatCurrency(stats.sales)}</p>
              <p className="gd-note">{historicalNote}</p>
            </div>
          )}
        </section>

        <section className="gd-card gd-s5" aria-label="Pedidos y platos">
          <dl className="gd-pair">
            <div>
              <dt>Pedidos del período</dt>
              <dd>{loading ? <span className="gd-skel gd-skel-lg" style={{ display: 'block', width: 80 }} aria-hidden="true" /> : <span className="gd-display">{stats.orders}</span>}</dd>
            </div>
            <div>
              <dt>Platos en el menú</dt>
              <dd>{loading ? <span className="gd-skel gd-skel-lg" style={{ display: 'block', width: 80 }} aria-hidden="true" /> : <span className="gd-display">{stats.dishes}</span>}</dd>
            </div>
          </dl>
        </section>

        <section className="gd-card gd-s7" aria-labelledby="gd-mesas">
          <h2 id="gd-mesas">Ocupación de mesas</h2>
          {occupancyLoading ? (
            <div aria-hidden="true">
              <div className="gd-skel gd-skel-lg" />
            </div>
          ) : tables.length === 0 ? (
            <p className="gd-empty">Aún no hay mesas configuradas. Créalas en la sección Mesas.</p>
          ) : (
            <>
              <div>
                <p className="gd-display">{occupiedTableIds.size} de {tables.length}</p>
                <p className="gd-note">
                  {occupiedTableIds.size === 0 ? 'Todas las mesas están libres' : 'mesas ocupadas ahora'}
                </p>
              </div>
              <ul className="gd-tables" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {sortedTables.map(t => {
                  const busy = occupiedTableIds.has(t.id);
                  return (
                    <li
                      key={t.id}
                      className="gd-table"
                      data-busy={busy}
                      aria-label={`Mesa ${t.table_number}, ${busy ? 'ocupada' : 'libre'}`}
                    >
                      {t.table_number}
                    </li>
                  );
                })}
              </ul>
              <div className="gd-legend" aria-hidden="true">
                <span><i className="gd-swatch" data-busy="true" /> Ocupada</span>
                <span><i className="gd-swatch" /> Libre</span>
              </div>
            </>
          )}
        </section>

        <section className="gd-card gd-s5" aria-labelledby="gd-servicio">
          <h2 id="gd-servicio">Tiempo promedio de servicio</h2>
          {serviceTimeLoading ? (
            <div className="gd-skel gd-skel-lg" aria-hidden="true" />
          ) : averageServiceTime !== null ? (
            <div>
              <p className="gd-display">{formatServiceTime(averageServiceTime)}</p>
              <p className="gd-note">{getPeriodLabel()}</p>
            </div>
          ) : (
            <p className="gd-empty">Aún no hay pedidos servidos en este período.</p>
          )}
        </section>

        <section className="gd-card" aria-labelledby="gd-popularidad">
          <h2 id="gd-popularidad">Platos más vendidos</h2>
          {popularDishesLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-hidden="true">
              <div className="gd-skel gd-skel-row" />
              <div className="gd-skel gd-skel-row" />
              <div className="gd-skel gd-skel-row" />
            </div>
          ) : popularDishes.length > 0 ? (
            <ol className="gd-rank">
              {popularDishes.map((dish, index) => (
                <li key={dish.menu_item_id}>
                  <span className="gd-rank-n">{index + 1}</span>
                  <span className="gd-rank-name">{dish.name}</span>
                  <span className="gd-rank-qty">{dish.total_quantity} {dish.total_quantity === 1 ? 'venta' : 'ventas'}</span>
                  <span className="gd-bar" style={{ width: `${(dish.total_quantity / maxQuantity) * 100}%` }} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="gd-empty">Aún no hay platos vendidos en este período.</p>
          )}
        </section>
      </div>
    </div>
  );
};

export default DashboardPage;
