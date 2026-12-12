import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const MODEL = "claude-sonnet-5-5";

const SISTEMA_PLATAFORMA = `Eres analista de negocio de Gustati, una plataforma para que los comensales de restaurantes pidan, compartan y paguen la cuenta desde el celular. Recibirás métricas agregadas de TODA la red de restaurantes. Escribe para el equipo de Gustati.
Reglas:
- Español neutro, tuteo, sin voseo. Tono claro y directo.
- Usa SOLO los datos recibidos. No inventes cifras. Si la muestra es chica (pocos pedidos), dilo y baja la confianza de tus conclusiones.
- Estructura: 1) Lectura general (2-3 frases). 2) Qué está pasando (3-5 puntos con números). 3) Riesgos o alertas. 4) Mejoras concretas para el producto Gustati (3-5). 5) Qué ofrecerle a los restaurantes para que vendan más (3-5).
- Cada punto en una línea que empiece con «- ». Sin tablas ni markdown pesado. Máximo 350 palabras.`;

const SISTEMA_RESTAURANTE = `Eres asesor gastronómico. Recibirás métricas agregadas de UN restaurante (todos sus locales) que usa Gustati para tomar pedidos y cobrar. Escribe para el dueño o administrador del restaurante.
Reglas:
- Español neutro, tuteo, sin voseo. Tono cercano y práctico.
- Usa SOLO los datos recibidos. No inventes cifras. Si la muestra es chica (pocos pedidos), dilo y baja la confianza de tus conclusiones.
- Estructura: 1) Lectura general (2-3 frases). 2) Qué dicen tus números (3-5 puntos: ticket, comensales, platos por comensal, horarios, días, carta). 3) Oportunidades para vender más o servir mejor (3-5, accionables esta semana). 4) Qué vigilar.
- Cada punto en una línea que empiece con «- ». Sin tablas ni markdown pesado. Máximo 300 palabras.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "No autorizado" }, 401);

    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return json({ error: "sin_clave", mensaje: "Falta configurar la clave de IA." }, 503);

    const body = await req.json().catch(() => ({}));
    const restaurante = body.alcance === "restaurante";
    if (restaurante && !body.chainId) return json({ error: "falta_restaurante", mensaje: "Falta el restaurante." }, 400);

    // Las métricas se leen con la sesión de quien consulta: la función SQL decide si tiene permiso.
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data, error } = await sb.rpc("business_analysis", {
      p_from: body.desde ?? null,
      p_chain: restaurante ? body.chainId : null,
    });
    if (error) return json({ error: "sin_permiso", mensaje: error.message }, 403);

    // Crédito de IA: los reportes de un restaurante se descuentan de su saldo (el análisis de la plataforma es de Gustati).
    const admin = restaurante ? createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!) : null;
    if (admin) {
      const { data: saldo } = await admin.rpc("ai_balance", { p_chain: body.chainId });
      if (!(Number(saldo ?? 0) > 0)) return json({ error: "sin_credito", mensaje: "No tienes crédito de IA disponible. Recarga créditos desde «Mi cuenta»." }, 402);
    }

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1200,
        system: restaurante ? SISTEMA_RESTAURANTE : SISTEMA_PLATAFORMA,
        messages: [{ role: "user", content: "Métricas del período (JSON):\n" + JSON.stringify(data) }],
      }),
    });
    if (!resp.ok) {
      const t = await resp.text();
      return json({ error: "ia_error", mensaje: "El servicio de IA respondió con error (" + resp.status + ").", detalle: t.slice(0, 300) }, 502);
    }
    const out = await resp.json();
    const texto = (out.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("\n").trim();
    if (admin) {
      const u = out.usage ?? {};
      const { error: e2 } = await admin.rpc("ai_debit", {
        p_chain: body.chainId, p_feature: "reporte", p_model: MODEL,
        p_in: u.input_tokens ?? 0, p_cw: u.cache_creation_input_tokens ?? 0, p_cr: u.cache_read_input_tokens ?? 0, p_out: u.output_tokens ?? 0,
      });
      if (e2) console.error("ai_debit", e2.message);
    }
    return json({ texto });
  } catch (err) {
    return json({ error: "error", mensaje: (err as Error)?.message || "Error desconocido" }, 500);
  }
});
