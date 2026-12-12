-- Referencia: aplicado vía MCP (migración planes_creditos_ia_v2).
-- Planes por local con descuento por volumen, créditos de IA incluidos por mes,
-- lotes de crédito con vencimiento (incluidos a fin de mes, comprados a 12 meses),
-- orden de consumo (incluidos primero) y compras de paquetes con Mercado Pago.
-- Sin pg_cron: ai_refresh vence lotes y otorga los incluidos del mes cada vez que se consulta o descuenta saldo.

-- 1. Planes
alter table public.plans
  add column if not exists included_credits numeric not null default 0,      -- por local y por mes
  add column if not exists per_location boolean not null default true,       -- el precio se multiplica por locales
  add column if not exists min_locations integer not null default 1,
  add column if not exists quote_from_locations integer,                     -- desde esta cantidad: a convenir
  add column if not exists volume_discounts jsonb not null default '[]'::jsonb, -- [{"min_locations":3,"pct":10}]
  add column if not exists annual_discount_pct numeric not null default 0,
  add column if not exists includes_payments boolean not null default true,
  add column if not exists price_note text;                                  -- p. ej. «+ IVA»

-- 2. Ajustes del crédito
alter table public.ai_settings
  add column if not exists usd_ars_rate numeric,                             -- tipo de cambio para cobrar paquetes en US$
  add column if not exists purchased_expiry_months integer not null default 12,
  add column if not exists low_balance_threshold numeric not null default 500;

-- 3. Tipos de movimiento
alter table public.ai_credit_ledger drop constraint if exists ai_credit_ledger_kind_check;
alter table public.ai_credit_ledger add constraint ai_credit_ledger_kind_check
  check (kind = any (array['purchase','grant','usage','adjust','included','expire']));

-- 4. Lotes de crédito
create table if not exists public.ai_credit_lots (
  id uuid primary key default gen_random_uuid(),
  chain_id uuid not null references public.chains(id) on delete cascade,
  source text not null check (source in ('included','purchase','grant')),
  credits numeric not null,
  remaining numeric not null,
  expires_at timestamptz,
  period date,
  ref text,
  created_at timestamptz not null default now()
);
create unique index if not exists ai_credit_lots_included_period on public.ai_credit_lots (chain_id, period) where source = 'included';
create unique index if not exists ai_credit_lots_ref on public.ai_credit_lots (ref) where ref is not null;
create index if not exists ai_credit_lots_chain on public.ai_credit_lots (chain_id) where remaining > 0;
alter table public.ai_credit_lots enable row level security;
drop policy if exists ai_lots_select on public.ai_credit_lots;
create policy ai_lots_select on public.ai_credit_lots for select to authenticated using (private.can_manage_chain(chain_id));

-- Saldos existentes → un lote otorgado sin vencimiento
insert into public.ai_credit_lots (chain_id, source, credits, remaining)
select chain_id, 'grant', ai_credits, ai_credits from public.chain_accounts a
where ai_credits > 0 and not exists (select 1 from public.ai_credit_lots l where l.chain_id = a.chain_id);

-- 5. Compras de paquetes
create table if not exists public.ai_credit_purchases (
  id uuid primary key default gen_random_uuid(),
  chain_id uuid not null references public.chains(id) on delete cascade,
  package_id uuid references public.ai_credit_packages(id) on delete set null,
  package_name text not null,
  credits numeric not null,
  price numeric not null,
  currency text not null,
  amount_ars numeric not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  mp_preference_id text,
  mp_payment_id text unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);
alter table public.ai_credit_purchases enable row level security;
drop policy if exists ai_purchases_select on public.ai_credit_purchases;
create policy ai_purchases_select on public.ai_credit_purchases for select to authenticated using (private.can_manage_chain(chain_id));

-- 6. Funciones
-- Suma un lote (cubre primero un saldo negativo) y registra el movimiento.
create or replace function private.ai_add_lot(p_chain uuid, p_source text, p_credits numeric, p_expires timestamptz,
  p_period date, p_ref text, p_kind text, p_note text)
returns numeric language plpgsql security definer set search_path to 'public' as $$
declare bal numeric; nuevo numeric;
begin
  if p_credits <= 0 then raise exception 'Créditos inválidos'; end if;
  select ai_credits into bal from chain_accounts where chain_id = p_chain for update;
  insert into ai_credit_lots (chain_id, source, credits, remaining, expires_at, period, ref)
    values (p_chain, p_source, p_credits, greatest(p_credits + least(coalesce(bal, 0), 0), 0), p_expires, p_period, p_ref);
  insert into chain_accounts (chain_id, ai_credits) values (p_chain, p_credits)
    on conflict (chain_id) do update set ai_credits = chain_accounts.ai_credits + p_credits, updated_at = now()
    returning ai_credits into nuevo;
  insert into ai_credit_ledger (chain_id, delta, kind, note) values (p_chain, p_credits, p_kind, nullif(trim(coalesce(p_note, '')), ''));
  return nuevo;
end $$;

-- Consume lotes: primero los incluidos del mes, después los que vencen antes.
create or replace function private.ai_consume(p_chain uuid, p_credits numeric)
returns void language plpgsql security definer set search_path to 'public' as $$
declare l record; falta numeric := p_credits; toma numeric;
begin
  for l in select id, remaining from ai_credit_lots
           where chain_id = p_chain and remaining > 0 and (expires_at is null or expires_at > now())
           order by (source = 'included') desc, expires_at nulls last, created_at
           for update loop
    exit when falta <= 0;
    toma := least(l.remaining, falta);
    update ai_credit_lots set remaining = remaining - toma where id = l.id;
    falta := falta - toma;
  end loop;
end $$;

-- Vence lotes y otorga los créditos incluidos del mes según el plan y la cantidad de locales.
create or replace function public.ai_refresh(p_chain uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare l record; pl plans; locales integer; mes date; fin timestamptz;
begin
  for l in select id, remaining from ai_credit_lots
           where chain_id = p_chain and remaining > 0 and expires_at is not null and expires_at <= now() for update loop
    update ai_credit_lots set remaining = 0 where id = l.id;
    update chain_accounts set ai_credits = ai_credits - l.remaining, updated_at = now() where chain_id = p_chain;
    insert into ai_credit_ledger (chain_id, delta, kind, note) values (p_chain, -l.remaining, 'expire', 'Vencimiento de créditos');
  end loop;

  select p.* into pl from chain_accounts a join plans p on p.id = a.plan_id where a.chain_id = p_chain;
  if pl.id is null or coalesce(pl.included_credits, 0) <= 0 then return; end if;
  mes := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date;
  if exists (select 1 from ai_credit_lots where chain_id = p_chain and source = 'included' and period = mes) then return; end if;
  select greatest(count(*), 1) into locales from branches where chain_id = p_chain;
  fin := ((mes + interval '1 month')::timestamp) at time zone 'America/Argentina/Buenos_Aires';
  perform private.ai_add_lot(p_chain, 'included',
    pl.included_credits * case when pl.per_location then locales else 1 end,
    fin, mes, null, 'included', 'Créditos incluidos del plan ' || pl.name);
end $$;

create or replace function public.ai_balance(p_chain uuid)
returns numeric language plpgsql security definer set search_path to 'public' as $$
begin
  perform ai_refresh(p_chain);
  return coalesce((select ai_credits from chain_accounts where chain_id = p_chain), 0);
end $$;

create or replace function public.ai_debit(p_chain uuid, p_feature text, p_model text, p_in integer, p_cw integer, p_cr integer, p_out integer)
returns numeric language plpgsql security definer set search_path to 'public' as $$
declare s ai_settings; r ai_model_rates; cost numeric := 0; creds numeric; nuevo numeric;
begin
  perform ai_refresh(p_chain);
  select * into s from ai_settings where id;
  select * into r from ai_model_rates where model = p_model;
  if r.model is not null then
    cost := (coalesce(p_in,0)*r.input_per_mtok + coalesce(p_cw,0)*r.cache_write_per_mtok + coalesce(p_cr,0)*r.cache_read_per_mtok + coalesce(p_out,0)*r.output_per_mtok) / 1000000.0;
  end if;
  if s.mode = 'tokens' or r.model is null then
    creds := (coalesce(p_in,0)+coalesce(p_cw,0)+coalesce(p_cr,0)+coalesce(p_out,0))::numeric / s.tokens_per_credit;
  else
    creds := cost * (1 + s.cost_markup_pct/100.0) / s.credit_usd_value;
  end if;
  creds := round(creds, 3);
  perform private.ai_consume(p_chain, creds);
  insert into chain_accounts (chain_id, ai_credits) values (p_chain, -creds)
    on conflict (chain_id) do update set ai_credits = chain_accounts.ai_credits - creds, updated_at = now()
    returning ai_credits into nuevo;
  insert into ai_credit_ledger (chain_id, delta, kind, feature, model, tokens, cost_usd)
    values (p_chain, -creds, 'usage', p_feature, p_model, jsonb_build_object('in',p_in,'cache_write',p_cw,'cache_read',p_cr,'out',p_out), round(cost,6));
  return nuevo;
end $$;

-- Carga manual del super admin: grant (sin vencimiento), purchase (vence a los N meses), adjust (+/−).
create or replace function public.ai_grant(p_chain uuid, p_credits numeric, p_kind text, p_note text)
returns numeric language plpgsql security definer set search_path to 'public' as $$
declare nuevo numeric; meses integer;
begin
  if not private.is_super_admin() then raise exception 'No autorizado'; end if;
  if p_kind not in ('grant','adjust','purchase') then raise exception 'Tipo inválido'; end if;
  if p_credits > 0 then
    select purchased_expiry_months into meses from ai_settings where id;
    return private.ai_add_lot(p_chain, case when p_kind = 'purchase' then 'purchase' else 'grant' end, p_credits,
      case when p_kind = 'purchase' then now() + make_interval(months => coalesce(meses, 12)) end, null, null, p_kind, p_note);
  end if;
  perform private.ai_consume(p_chain, -p_credits);
  insert into chain_accounts (chain_id, ai_credits) values (p_chain, p_credits)
    on conflict (chain_id) do update set ai_credits = chain_accounts.ai_credits + p_credits, updated_at = now()
    returning ai_credits into nuevo;
  insert into ai_credit_ledger (chain_id, delta, kind, note) values (p_chain, p_credits, 'adjust', nullif(trim(coalesce(p_note, '')), ''));
  return nuevo;
end $$;

-- Acredita una compra aprobada por Mercado Pago (una sola vez por pago). Solo service_role.
create or replace function public.ai_purchase_approve(p_purchase uuid, p_payment text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare pu ai_credit_purchases; meses integer;
begin
  select * into pu from ai_credit_purchases where id = p_purchase for update;
  if pu.id is null or pu.status = 'approved' then return false; end if;
  select purchased_expiry_months into meses from ai_settings where id;
  update ai_credit_purchases set status = 'approved', mp_payment_id = p_payment, approved_at = now() where id = p_purchase;
  perform private.ai_add_lot(pu.chain_id, 'purchase', pu.credits, now() + make_interval(months => coalesce(meses, 12)),
    null, 'mp:' || p_payment, 'purchase', 'Compra ' || pu.package_name || ' (Mercado Pago)');
  return true;
end $$;

-- Resumen para «Mi cuenta»: saldo, incluidos del mes, comprados, próximo vencimiento y aviso.
create or replace function public.ai_account_summary(p_chain uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare s ai_settings; mes date; incl numeric; incl_rest numeric; otros numeric; prox record; bal numeric;
begin
  if not private.can_manage_chain(p_chain) then raise exception 'Sin acceso a este restaurante'; end if;
  perform ai_refresh(p_chain);
  select * into s from ai_settings where id;
  mes := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date;
  select coalesce(sum(credits), 0), coalesce(sum(remaining), 0) into incl, incl_rest
    from ai_credit_lots where chain_id = p_chain and source = 'included' and period = mes;
  select coalesce(sum(remaining), 0) into otros from ai_credit_lots
    where chain_id = p_chain and source <> 'included' and remaining > 0 and (expires_at is null or expires_at > now());
  select expires_at, remaining into prox from ai_credit_lots
    where chain_id = p_chain and source <> 'included' and remaining > 0 and expires_at > now() order by expires_at limit 1;
  bal := coalesce((select ai_credits from chain_accounts where chain_id = p_chain), 0);
  return jsonb_build_object(
    'balance', bal,
    'included_month', incl,
    'included_remaining', incl_rest,
    'included_used_pct', case when incl > 0 then round((incl - incl_rest) * 100 / incl) else null end,
    'other_remaining', otros,
    'next_expiry', prox.expires_at,
    'next_expiry_credits', prox.remaining,
    'low_balance_threshold', s.low_balance_threshold,
    'usd_ars_rate', s.usd_ars_rate,
    'purchased_expiry_months', s.purchased_expiry_months);
end $$;

revoke all on function public.ai_refresh(uuid) from public, anon, authenticated;
revoke all on function public.ai_balance(uuid) from public, anon, authenticated;
revoke all on function public.ai_debit(uuid, text, text, integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.ai_purchase_approve(uuid, text) from public, anon, authenticated;
revoke all on function private.ai_add_lot(uuid, text, numeric, timestamptz, date, text, text, text) from public, anon, authenticated;
revoke all on function private.ai_consume(uuid, numeric) from public, anon, authenticated;
revoke all on function public.ai_account_summary(uuid) from public, anon;
grant execute on function public.ai_account_summary(uuid) to authenticated;
revoke all on function public.ai_grant(uuid, numeric, text, text) from public, anon;
grant execute on function public.ai_grant(uuid, numeric, text, text) to authenticated;
grant execute on function public.ai_refresh(uuid), public.ai_balance(uuid), public.ai_purchase_approve(uuid, text),
  public.ai_debit(uuid, text, text, integer, integer, integer, integer) to service_role;

-- 7. (migración ai_lots_purchases_revoke_anon) Solo lectura para usuarios con sesión; nada para anónimos.
revoke all on public.ai_credit_lots from anon;
revoke all on public.ai_credit_purchases from anon;
revoke insert, update, delete on public.ai_credit_lots from authenticated;
revoke insert, update, delete on public.ai_credit_purchases from authenticated;

-- 8. (migración moneda_por_pais_empresa) País de la empresa = moneda de cobro: AR en pesos, resto en dólares.
alter table public.chain_fiscal add column if not exists country text not null default 'AR' check (country ~ '^[A-Z]{2}$');
alter table public.chain_fiscal add column if not exists tax_id text;
alter table public.plans add column if not exists price_monthly_usd numeric check (price_monthly_usd is null or price_monthly_usd >= 0);
alter table public.ai_credit_packages add column if not exists price_usd numeric check (price_usd is null or price_usd >= 0);
-- Paquetes en pesos al dólar oficial vendedor BNA del 11/12/2026 (ARS 1.655), redondeado:
-- 5.000 → 8.500 · 15.000 → 25.000 · 50.000 → 83.000 · 150.000 → 248.000 (US$ 5 / 15 / 50 / 150 quedan en price_usd).
-- Planes en dólares: Esencial US$ 18, Completo y Cadena US$ 30 por local.

-- 9. (migraciones pais_empresa_solo_super_admin y pais_empresa_guard_claims_vacios)
-- Trigger private.chain_fiscal_country_guard en chain_fiscal: un usuario con sesión que no es super admin
-- no cambia el país (al crear queda AR; al editar se conserva). service_role y SQL directo, sin restricción.
