// Compra de un paquete de créditos de IA: crea la compra pendiente y una preferencia de
// Checkout Pro en la cuenta de Mercado Pago de Gustati (no la del restaurante).
// Secretos: MERCADOPAGO_PLATFORM_ACCESS_TOKEN (producción) o, si falta, MERCADOPAGO_PLATFORM_TEST_ACCESS_TOKEN (pruebas).
// Moneda según el país de la empresa (chain_fiscal.country): Argentina paga en pesos (price);
// el resto, en dólares (price_usd), que todavía no tiene medio de pago online.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Solo se vuelve a estas direcciones después de pagar.
const RETORNOS = [/^https:\/\/admin\.gustati\.app$/, /^https:\/\/[a-z0-9-]+\.krikorian\.ar$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  try {
    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "no_autorizado", mensaje: "Inicia sesión de nuevo." }, 401);
    const body = await req.json().catch(() => ({}));
    const chainId = String(body.chainId ?? "");
    const packageId = String(body.packageId ?? "");
    if (!UUID.test(chainId) || !UUID.test(packageId)) return json({ error: "datos", mensaje: "Faltan datos." }, 400);

    const url = Deno.env.get("SUPABASE_URL")!;
    // Permiso: el resumen de la cuenta solo responde a quien administra la cadena.
    const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: who } = await user.auth.getUser();
    const { error: ePerm } = await user.rpc("ai_account_summary", { p_chain: chainId });
    if (ePerm || !who?.user) return json({ error: "sin_permiso", mensaje: "No tienes acceso a este restaurante." }, 403);

    const prodToken = Deno.env.get("MERCADOPAGO_PLATFORM_ACCESS_TOKEN")?.trim();
    const testToken = Deno.env.get("MERCADOPAGO_PLATFORM_TEST_ACCESS_TOKEN")?.trim();
    const token = prodToken || testToken;
    if (!token) return json({ error: "sin_pago", mensaje: "El pago online todavía no está habilitado. Pide la recarga al equipo de Gustati." }, 503);
    const sandbox = !prodToken;

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: pack } = await admin.from("ai_credit_packages").select("*").eq("id", packageId).eq("active", true).maybeSingle();
    if (!pack) return json({ error: "paquete", mensaje: "Ese paquete ya no está disponible." }, 404);

    const { data: fiscal } = await admin.from("chain_fiscal").select("country").eq("chain_id", chainId).maybeSingle();
    const pais = String(fiscal?.country || "AR").toUpperCase();
    if (pais !== "AR") return json({ error: "exterior", mensaje: "El pago online en dólares todavía no está disponible. Escríbele al equipo de Gustati para recargar créditos." }, 503);
    const moneda = "ARS";
    const ars = Math.round(Number(pack.price) * 100) / 100;
    if (!(ars > 0)) return json({ error: "precio", mensaje: "El paquete no tiene precio en pesos." }, 400);

    const { data: compra, error: eIns } = await admin.from("ai_credit_purchases").insert({
      chain_id: chainId, package_id: pack.id, package_name: pack.name, credits: pack.credits,
      price: pack.price, currency: moneda, amount_ars: ars, created_by: who.user.id,
    }).select("id").single();
    if (eIns || !compra) return json({ error: "compra", mensaje: "No se pudo iniciar la compra." }, 500);

    const origen = String(body.returnOrigin ?? "");
    const vuelta = RETORNOS.some((r) => r.test(origen)) ? `${origen}${String(body.returnPath ?? "").startsWith("/") ? body.returnPath : ""}` : "https://admin.gustati.app";
    const sep = vuelta.includes("?") ? "&" : "?";
    const pref = {
      items: [{ id: pack.id, title: `Gustati · ${pack.name}: ${Number(pack.credits).toLocaleString("es-AR")} créditos de IA`, quantity: 1, unit_price: ars, currency_id: "ARS" }],
      external_reference: compra.id,
      notification_url: `${url}/functions/v1/ai-credits-webhook?source_news=webhooks`,
      back_urls: { success: `${vuelta}${sep}compra=ok`, pending: `${vuelta}${sep}compra=pendiente`, failure: `${vuelta}${sep}compra=error` },
      auto_return: "approved",
      statement_descriptor: "GUSTATI",
      metadata: { chain_id: chainId, purchase_id: compra.id },
    };
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Idempotency-Key": compra.id },
      body: JSON.stringify(pref),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("mp preference", r.status, JSON.stringify(out).slice(0, 300));
      await admin.from("ai_credit_purchases").update({ status: "cancelled" }).eq("id", compra.id);
      return json({ error: "mp", mensaje: "Mercado Pago no pudo iniciar el pago. Intenta de nuevo." }, 502);
    }
    await admin.from("ai_credit_purchases").update({ mp_preference_id: out.id }).eq("id", compra.id);
    return json({ url: sandbox ? (out.sandbox_init_point || out.init_point) : out.init_point, sandbox, monto: ars });
  } catch (err) {
    console.error(err);
    return json({ error: "error", mensaje: "No se pudo iniciar la compra." }, 500);
  }
});
