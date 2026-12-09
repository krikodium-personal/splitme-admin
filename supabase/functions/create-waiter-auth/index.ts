import "jsr:@std/dotenv/load";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Solo un administrador autenticado del local del mesero (o super admin) puede crear o cambiar credenciales
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: { user: caller } } = token ? await supabase.auth.getUser(token) : { data: { user: null } };
    if (!caller) return json({ error: "No autorizado" }, 401);

    const { waiter_id, email, password } = await req.json();
    if (!waiter_id || !email) return json({ error: "waiter_id y email son requeridos" }, 400);
    if (!password || password.length < 6) return json({ error: "password es requerido (mín. 6 caracteres)" }, 400);

    const { data: target } = await supabase.from("waiters").select("restaurant_id, user_id").eq("id", waiter_id).single();
    const { data: profile } = await supabase.from("profiles").select("role, restaurant_id, chain_id").eq("id", caller.id).single();
    let allowed = profile?.role === "super_admin";
    if (!allowed && target?.restaurant_id && profile?.role === "restaurant_admin") {
      if (profile.restaurant_id === target.restaurant_id) allowed = true;
      else if (profile.chain_id) {
        const { data: rest } = await supabase.from("restaurants").select("chain_id").eq("id", target.restaurant_id).single();
        allowed = rest?.chain_id === profile.chain_id;
      }
    }
    if (!allowed) return json({ error: "Sin permiso para este mesero" }, 403);

    if (target?.user_id) {
      const { error: updateAuthError } = await supabase.auth.admin.updateUserById(target.user_id, { password });
      if (updateAuthError) return json({ error: updateAuthError.message }, 400);
      const { error: updateEmailError } = await supabase.from("waiters").update({ email: email.trim() }).eq("id", waiter_id);
      if (updateEmailError) return json({ error: updateEmailError.message }, 500);
      return json({ success: true });
    }

    const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
      email: email.trim(),
      password,
      email_confirm: true,
    });
    if (authError) return json({ error: authError.message }, 400);

    const { error: updateError } = await supabase
      .from("waiters")
      .update({ user_id: authUser.user.id, email: email.trim() })
      .eq("id", waiter_id);
    if (updateError) return json({ error: "Usuario creado pero falló al vincular: " + updateError.message }, 500);

    return json({ success: true, user_id: authUser.user.id });
  } catch (err) {
    return json({ error: (err as Error)?.message || "Error desconocido" }, 500);
  }
});
