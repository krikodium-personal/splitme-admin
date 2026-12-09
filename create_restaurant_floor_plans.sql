-- Plano del salón por local (forma, elementos fijos y posición de las mesas). Ya aplicado en producción.
create table if not exists public.restaurant_floor_plans (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  layout jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.restaurant_floor_plans enable row level security;
create policy floor_plans_manage on public.restaurant_floor_plans
  for all using (private.can_manage_restaurant(restaurant_id)) with check (private.can_manage_restaurant(restaurant_id));
create policy floor_plans_read_staff on public.restaurant_floor_plans
  for select using (private.is_waiter_or_manager(restaurant_id));
