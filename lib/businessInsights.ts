// Cálculos y hallazgos automáticos sobre el resultado de public.business_analysis().
// Son reglas determinísticas: sirven siempre, aunque no haya IA configurada.

export type Analisis = {
  generado: string;
  desde: string | null;
  alcance: 'plataforma' | 'restaurante';
  totales: {
    pedidos: number; pedidos_cerrados: number; pedidos_abiertos: number; ventas_pedidos: number;
    comensales: number; pedidos_con_comensales: number; ventas_en_pedidos_con_comensales: number;
    platos: number; pedidos_con_platos: number; platos_en_pedidos_con_comensales: number; comensales_en_pedidos_con_platos: number;
    cobros_pagados: number; ventas_cobradas: number; primer_pedido: string | null; ultimo_pedido: string | null;
  };
  por_local: { branch_id: string; local: string; cadena_id: string | null; cadena: string | null; pedidos: number; ventas: number; comensales: number; platos: number; pedidos_con_platos: number }[];
  por_dia_semana: { dow: number; pedidos: number; ventas: number }[];
  por_hora: { hora: number; pedidos: number }[];
  top_platos: { nombre: string; cantidad: number; ventas: number }[];
  menu: { total: number; sin_pedidos: number };
  medios_pago: { metodo: string; cobros: number; monto: number }[];
  pagos_divididos: number;
  pedidos_con_cobro: number;
  distribucion_comensales: { comensales: number; pedidos: number }[];
  resenas: { cantidad: number; promedio_local: number | null; promedio_mesero: number | null; promedio_plato: number | null };
};

export type Hallazgo = { tono: 'atencion' | 'oportunidad' | 'positivo' | 'info'; titulo: string; detalle: string };

export const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const div = (a: number, b: number) => (b > 0 ? a / b : null);
export const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const n0 = (n: number) => Math.round(n).toLocaleString('es-AR');
const n1 = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
const ars = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;

export function indicadores(a: Analisis) {
  const t = a.totales;
  return {
    pedidos: t.pedidos,
    ventas: t.ventas_pedidos,
    ticketPromedio: div(t.ventas_pedidos, t.pedidos),
    comensales: t.comensales,
    comensalesPorPedido: div(t.comensales, t.pedidos_con_comensales),
    ticketPorComensal: div(t.ventas_en_pedidos_con_comensales, t.comensales),
    platosPorPedido: div(t.platos, t.pedidos_con_platos),
    platosPorComensal: div(t.platos_en_pedidos_con_comensales, t.comensales_en_pedidos_con_platos),
    coberturaComensales: pct(t.pedidos_con_comensales, t.pedidos),
  };
}

export function hallazgos(a: Analisis): Hallazgo[] {
  const out: Hallazgo[] = [];
  const t = a.totales;
  const k = indicadores(a);
  const plataforma = a.alcance === 'plataforma';

  if (t.pedidos === 0) {
    return [{ tono: 'info', titulo: 'Todavía no hay pedidos en este período', detalle: 'Cuando haya actividad, acá aparecerán hallazgos y recomendaciones automáticas.' }];
  }

  if (t.pedidos < 30) {
    out.push({
      tono: 'info',
      titulo: `Muestra chica: ${t.pedidos} ${t.pedidos === 1 ? 'pedido' : 'pedidos'}`,
      detalle: 'Los promedios y los patrones con tan pocos pedidos son orientativos; se vuelven confiables con más volumen.',
    });
  }

  // Pedidos que nunca se cierran
  const abiertos = pct(t.pedidos_abiertos, t.pedidos);
  if (abiertos !== null && abiertos >= 50 && t.pedidos >= 5) {
    out.push({
      tono: 'atencion',
      titulo: `${n0(abiertos)}% de los pedidos figura como abierto`,
      detalle: plataforma
        ? 'Si los pedidos no se cierran en el sistema, las ventas y las comisiones quedan subestimadas. Conviene revisar si los locales cierran la mesa al cobrar, o cerrar solos los pedidos viejos.'
        : 'Cerrar la mesa en el sistema al cobrar mantiene limpias las ventas y el historial. Revisa con el equipo del salón si se está cerrando cada pedido.',
    });
  }

  // Dato de comensales
  if (k.coberturaComensales !== null && k.coberturaComensales < 80) {
    out.push({
      tono: 'atencion',
      titulo: `Falta la cantidad de comensales en ${n0(100 - k.coberturaComensales)}% de los pedidos`,
      detalle: 'Sin ese dato no se puede medir bien el ticket por comensal ni los platos por comensal. Mejora posible del sistema: pedirlo siempre al abrir la mesa.',
    });
  }

  // Platos por comensal
  if (k.platosPorComensal !== null && t.comensales_en_pedidos_con_platos >= 5) {
    if (k.platosPorComensal < 1.5) {
      out.push({
        tono: 'oportunidad',
        titulo: `Cada comensal pide ${n1(k.platosPorComensal)} platos en promedio`,
        detalle: plataforma
          ? 'Hay margen para sugerencias dentro de la app (entradas, bebidas, postres) que suban el consumo por persona.'
          : 'Sugerir entrada, bebida o postre desde el mesero y destacar combos en la carta puede subir el consumo por persona.',
      });
    } else if (k.platosPorComensal >= 3) {
      out.push({
        tono: 'positivo',
        titulo: `Buen consumo por comensal: ${n1(k.platosPorComensal)} platos`,
        detalle: 'Los comensales piden varios platos cada uno; vale la pena sostener esa oferta.',
      });
    }
  }

  // Horas pico
  const totalH = a.por_hora.reduce((s, h) => s + h.pedidos, 0);
  if (totalH >= 10) {
    const orden = [...a.por_hora].sort((x, y) => y.pedidos - x.pedidos);
    const top = orden.slice(0, 2);
    const share = pct(top.reduce((s, h) => s + h.pedidos, 0), totalH);
    if (share !== null && share >= 40) {
      const horas = top.map(h => `${h.hora}:00`).sort().join(' y ');
      out.push({
        tono: 'oportunidad',
        titulo: `Los pedidos se concentran a las ${horas}`,
        detalle: plataforma
          ? `Esas dos franjas reúnen ${n0(share)}% de los pedidos: es cuando más importa que la app y el cobro anden perfecto.`
          : `Esas dos franjas reúnen ${n0(share)}% de los pedidos. Refuerza el personal en ese horario y ofrece promociones fuera de él para repartir la demanda.`,
      });
    }
  }

  // Días de la semana
  const totalD = a.por_dia_semana.reduce((s, d) => s + d.pedidos, 0);
  if (totalD >= 14 && a.por_dia_semana.length >= 3) {
    const orden = [...a.por_dia_semana].sort((x, y) => y.pedidos - x.pedidos);
    const fuerte = orden[0];
    const flojo = orden[orden.length - 1];
    out.push({
      tono: 'info',
      titulo: `${DIAS[fuerte.dow]} es el día más fuerte y ${DIAS[flojo.dow]} el más flojo`,
      detalle: plataforma
        ? 'Sirve para planificar soporte y campañas.'
        : `Una promoción pensada para el ${DIAS[flojo.dow].toLowerCase()} puede equilibrar la semana.`,
    });
  }

  // Carta
  if (a.menu.total >= 10) {
    const sin = pct(a.menu.sin_pedidos, a.menu.total);
    if (sin !== null && sin >= 50 && t.pedidos >= 10) {
      out.push({
        tono: 'oportunidad',
        titulo: `${n0(sin)}% de los platos de la carta no tuvo pedidos`,
        detalle: plataforma
          ? 'Cartas muy largas con poca rotación: la app puede ayudar a destacar platos y a detectar cuáles conviene retirar.'
          : `${a.menu.sin_pedidos} de ${a.menu.total} platos no se pidieron. Considera simplificar la carta, destacar los más rentables o revisar fotos y descripciones.`,
      });
    }
  }
  const platosTotal = a.top_platos.reduce((s, p) => s + p.cantidad, 0);
  if (a.top_platos.length > 0 && t.platos >= 15) {
    const share = pct(a.top_platos[0].cantidad, t.platos);
    if (share !== null && share >= 25) {
      out.push({
        tono: 'info',
        titulo: `«${a.top_platos[0].nombre}» concentra ${n0(share)}% de los platos pedidos`,
        detalle: 'Un plato muy dominante puede ser tu insignia, pero también un riesgo si falta stock o se altera la receta.',
      });
    }
  }
  void platosTotal;

  // Pagos
  if (a.pedidos_con_cobro >= 5) {
    const dividido = pct(a.pagos_divididos, a.pedidos_con_cobro);
    if (dividido !== null && dividido >= 30) {
      out.push({
        tono: 'positivo',
        titulo: `${n0(dividido)}% de las mesas dividió la cuenta`,
        detalle: 'La división de cuenta es un diferencial real: se usa mucho y reduce la fricción al cobrar.',
      });
    }
  }
  const totalCobros = a.medios_pago.reduce((s, m) => s + m.cobros, 0);
  if (totalCobros >= 5) {
    const mp = a.medios_pago.find(m => /mercado/i.test(m.metodo));
    const efectivo = a.medios_pago.find(m => /efectivo/i.test(m.metodo));
    const shareMp = pct(mp?.cobros || 0, totalCobros) ?? 0;
    const shareEf = pct(efectivo?.cobros || 0, totalCobros) ?? 0;
    if (shareMp < 30) {
      out.push({
        tono: 'oportunidad',
        titulo: `Solo ${n0(shareMp)}% de los cobros pasa por Mercado Pago`,
        detalle: plataforma
          ? `El efectivo y la transferencia (${n0(shareEf)}% efectivo) dominan. Impulsar el pago digital desde la app mejoraría la trazabilidad de las ventas.`
          : 'Incentivar el pago desde la app (por ejemplo con un beneficio) agiliza el cierre de la mesa y reduce el manejo de efectivo.',
      });
    }
  }

  // Reseñas
  if (a.resenas.cantidad >= 5 && a.resenas.promedio_local !== null) {
    if (a.resenas.promedio_local < 4) {
      out.push({
        tono: 'atencion',
        titulo: `La calificación del local es ${n1(a.resenas.promedio_local)} sobre 5`,
        detalle: 'Revisa los comentarios más recientes en «Calidad» para encontrar el punto a mejorar.',
      });
    } else if (a.resenas.promedio_local >= 4.5) {
      out.push({
        tono: 'positivo',
        titulo: `Excelente calificación: ${n1(a.resenas.promedio_local)} sobre 5`,
        detalle: 'Los comensales están muy conformes; vale la pena difundirlo.',
      });
    }
  }

  // Comparaciones entre locales / restaurantes
  const conPedidos = a.por_local.filter(l => l.pedidos > 0);
  if (plataforma) {
    const porCadena = agruparPorCadena(a);
    const sinActividad = porCadena.filter(c => c.pedidos === 0);
    if (porCadena.length >= 2 && sinActividad.length > 0) {
      out.push({
        tono: 'atencion',
        titulo: `${sinActividad.length} de ${porCadena.length} restaurantes sin pedidos en el período`,
        detalle: `${sinActividad.map(c => c.nombre).join(', ')}. Conviene contactarlos: puede ser un problema de adopción o de configuración.`,
      });
    }
    const totalVentas = porCadena.reduce((s, c) => s + c.ventas, 0);
    if (porCadena.length >= 3 && totalVentas > 0) {
      const lider = [...porCadena].sort((x, y) => y.ventas - x.ventas)[0];
      const share = pct(lider.ventas, totalVentas);
      if (share !== null && share >= 60) {
        out.push({
          tono: 'atencion',
          titulo: `${lider.nombre} explica ${n0(share)}% de las ventas`,
          detalle: 'Los resultados dependen mucho de un solo cliente: conviene diversificar y cuidar esa cuenta.',
        });
      }
    }
  } else if (conPedidos.length >= 2) {
    const tickets = conPedidos.map(l => ({ local: l.local, ticket: l.ventas / l.pedidos }));
    const promedio = tickets.reduce((s, x) => s + x.ticket, 0) / tickets.length;
    const bajo = tickets.filter(x => x.ticket < promedio * 0.75);
    if (bajo.length > 0 && conPedidos.reduce((s, l) => s + l.pedidos, 0) >= 10) {
      out.push({
        tono: 'oportunidad',
        titulo: `${bajo.map(b => b.local).join(', ')} ${bajo.length === 1 ? 'tiene' : 'tienen'} un ticket por debajo del promedio de la cadena`,
        detalle: `El promedio de la cadena es ${ars(promedio)}. Revisa si el menú, los precios o las sugerencias del mesero explican la diferencia.`,
      });
    }
  }

  return out;
}

export function agruparPorCadena(a: Analisis) {
  const m = new Map<string, { id: string; nombre: string; pedidos: number; ventas: number; comensales: number; platos: number; pedidosConPlatos: number; locales: number }>();
  for (const l of a.por_local) {
    const id = l.cadena_id || 'sin-cadena';
    const c = m.get(id) || { id, nombre: l.cadena || 'Sin restaurante', pedidos: 0, ventas: 0, comensales: 0, platos: 0, pedidosConPlatos: 0, locales: 0 };
    c.pedidos += l.pedidos; c.ventas += Number(l.ventas); c.comensales += l.comensales; c.platos += Number(l.platos); c.pedidosConPlatos += l.pedidos_con_platos; c.locales += 1;
    m.set(id, c);
  }
  return [...m.values()].sort((x, y) => y.ventas - x.ventas);
}
