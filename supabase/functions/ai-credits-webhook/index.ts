// Aviso de Mercado Pago por la compra de créditos de IA. No confía en el aviso:
// consulta el pago con el token de Gustati y acredita una sola vez (ai_purchase_approve).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ok = () => new Response("ok", { status: 200 });

Deno.serve(async (req) => {
  try {
    const u = new URL(req.url);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const tipo = String(body.type ?? body.topic ?? u.searchParams.get("type") ?? u.searchParams.get("topic") ?? "");
    const id = String(body.data?.id ?? u.searchParams.get("data.id") ?? u.searchParams.get("id") ?? "");
    if (tipo !== "payment" || !/^\d+$/.test(id)) return ok();

    const token = Deno.env.get("MERCADOPAGO_PLATFORM_ACCESS_TOKEN")?.trim() || Deno.env.get("MERCADOPAGO_PLATFORM_TEST_ACCESS_TOKEN")?.trim();
    if (!token) return new Response("sin token", { status: 503 });
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 404) return ok();
    if (!r.ok) return new Response("mp", { status: 502 }); // MP reintenta
    const pago = await r.json();

    const compraId = String(pago.external_reference ?? "");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: compra } = await admin.from("ai_credit_purchases").select("*").eq("id", compraId).maybeSingle();
    if (!compra) return ok(); // no es una compra de créditos

    if (pago.status === "approved") {
      if (pago.currency_id !== "ARS" || Number(pago.transaction_amount) + 0.5 < Number(compra.amount_ars)) {
        console.error("monto no coincide", compraId, pago.transaction_amount, compra.amount_ars);
        return ok();
      }
      const { error } = await admin.rpc("ai_purchase_approve", { p_purchase: compraId, p_payment: String(pago.id) });
      if (error) { console.error("approve", error.message); return new Response("db", { status: 500 }); }
    } else if (["rejected", "cancelled", "refunded", "charged_back"].includes(pago.status) && compra.status === "pending") {
      await admin.from("ai_credit_purchases").update({ status: pago.status === "rejected" ? "rejected" : "cancelled", mp_payment_id: String(pago.id) }).eq("id", compraId);
    }
    return ok();
  } catch (err) {
    console.error(err);
    return new Response("error", { status: 500 });
  }
});
