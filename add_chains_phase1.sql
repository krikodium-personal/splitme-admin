-- Restaurantes (cadenas) y locales — FASE 1 (aditiva: no cambia el comportamiento actual)
-- Hoy "restaurants" es en realidad un LOCAL. Se agrega "chains" (el restaurante/cadena) por encima.
-- Cada local existente queda en su propia cadena de 1 local y en modo 'per_local' (menú propio), igual que hoy.
-- Reversión: ver bloque al final.

-- 1) Restaurante (cadena)
create table if not exists public.chains (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  logo_url text,
  -- shared: un menú, mismos precios · shared_local_prices: mismo menú, precio propio por local · per_local: menú propio por local
  menu_mode text not null default 'per_local' check (menu_mode in ('shared','shared_local_prices','per_local')),
  created_at timestamptz not null default now()
);

alter table public.restaurants add column if not exists chain_id uuid references public.chains(id);
alter table public.profiles add column if not exists chain_id uuid references public.chains(id);

-- Backfill: una cadena por cada local existente
do $$
declare r record; cid uuid;
begin
  for r in select id, name, logo_url from public.restaurants where chain_id is null loop
    insert into public.chains(name, logo_url) values (r.name, r.logo_url) returning id into cid;
    update public.restaurants set chain_id = cid where id = r.id;
  end loop;
end $$;

-- Un local nuevo sin cadena (p. ej. el alta actual del panel) crea su propia cadena
create or replace function public.restaurants_ensure_chain() returns trigger
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if new.chain_id is null then
    insert into public.chains(name, logo_url) values (new.name, new.logo_url) returning id into cid;
    new.chain_id := cid;
  end if;
  return new;
end $$;
drop trigger if exists trg_restaurants_ensure_chain on public.restaurants;
create trigger trg_restaurants_ensure_chain before insert on public.restaurants
  for each row execute function public.restaurants_ensure_chain();

-- 2) Contenido que puede ser de la cadena (restaurant_id nulo) o de un local (restaurant_id con valor)
do $$
declare t text;
begin
  foreach t in array array['categories','menu_items','menu_section_headers','banners','promotions','variant_templates'] loop
    execute format('alter table public.%I add column if not exists chain_id uuid references public.chains(id)', t);
    execute format('update public.%I x set chain_id = r.chain_id from public.restaurants r where r.id = x.restaurant_id and x.chain_id is null', t);
    execute format('alter table public.%I alter column restaurant_id drop not null', t);
    execute format('create index if not exists %I on public.%I(chain_id)', t || '_chain_id_idx', t);
  end loop;
end $$;

-- Al insertar con restaurant_id y sin chain_id (código actual), se completa sola
create or replace function public.fill_chain_from_restaurant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.chain_id is null and new.restaurant_id is not null then
    select chain_id into new.chain_id from public.restaurants where id = new.restaurant_id;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['categories','menu_items','menu_section_headers','banners','promotions','variant_templates'] loop
    execute format('drop trigger if exists trg_fill_chain on public.%I', t);
    execute format('create trigger trg_fill_chain before insert or update of restaurant_id on public.%I for each row execute function public.fill_chain_from_restaurant()', t);
  end loop;
end $$;

-- 3) Ajustes por local sobre un plato de la cadena: precio propio, disponibilidad y STOCK (siempre del local)
create table if not exists public.menu_item_locales (
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  price numeric,                 -- nulo = usa el precio del plato central
  is_available boolean,          -- nulo = usa el del plato central
  stock_quantity integer,        -- nulo = sin control de stock
  updated_at timestamptz not null default now(),
  primary key (menu_item_id, restaurant_id)
);
create index if not exists menu_item_locales_rest_idx on public.menu_item_locales(restaurant_id);

-- 4) Alcance de banners y promociones de cadena: sin filas = toda la cadena; con filas = solo esos locales
create table if not exists public.banner_locales (
  banner_id uuid not null references public.banners(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  primary key (banner_id, restaurant_id)
);
create table if not exists public.promotion_locales (
  promotion_id uuid not null references public.promotions(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  primary key (promotion_id, restaurant_id)
);

-- 5) Permisos: lectura pública (el menú lo ve el comensal); escritura de super admin o de quien administra la cadena
create or replace function private.can_manage_chain(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role = 'super_admin'
           or p.chain_id = cid
           or p.restaurant_id in (select id from public.restaurants where chain_id = cid))
  );
$$;
create or replace function private.can_manage_restaurant(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role = 'super_admin' or p.restaurant_id = rid
           or p.chain_id = (select chain_id from public.restaurants where id = rid))
  );
$$;

alter table public.chains enable row level security;
alter table public.menu_item_locales enable row level security;
alter table public.banner_locales enable row level security;
alter table public.promotion_locales enable row level security;

create policy chains_select on public.chains for select using (true);
create policy chains_write on public.chains for all using (private.can_manage_chain(id)) with check (private.can_manage_chain(id));
create policy chains_insert_super on public.chains for insert with check (private.is_super_admin());

create policy mil_select on public.menu_item_locales for select using (true);
create policy mil_write on public.menu_item_locales for all using (private.can_manage_restaurant(restaurant_id)) with check (private.can_manage_restaurant(restaurant_id));

create policy bl_select on public.banner_locales for select using (true);
create policy bl_write on public.banner_locales for all using (private.can_manage_restaurant(restaurant_id)) with check (private.can_manage_restaurant(restaurant_id));

create policy pl_select on public.promotion_locales for select using (true);
create policy pl_write on public.promotion_locales for all using (private.can_manage_restaurant(restaurant_id)) with check (private.can_manage_restaurant(restaurant_id));

-- Las funciones de los triggers no deben poder llamarse desde la API
revoke execute on function public.restaurants_ensure_chain() from public, anon, authenticated;
revoke execute on function public.fill_chain_from_restaurant() from public, anon, authenticated;

-- Reversión (solo si hiciera falta; antes de usar las tablas nuevas):
--   drop table promotion_locales, banner_locales, menu_item_locales;
--   drop trigger trg_fill_chain on <cada tabla>; drop function fill_chain_from_restaurant();
--   alter table <cada tabla> drop column chain_id;  (restaurant_id volvería a NOT NULL en banners, menu_section_headers, promotions, variant_templates)
--   drop trigger trg_restaurants_ensure_chain on restaurants; drop function restaurants_ensure_chain();
--   alter table restaurants drop column chain_id; alter table profiles drop column chain_id; drop table chains;
