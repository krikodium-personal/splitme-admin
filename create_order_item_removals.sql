-- Motivos de productos quitados de un pedido (ya aplicado en producción como migración «order_item_removals»).
-- El comensal ve guest_message en su app; el trigger crea la notificación del mesero (campana + push).
create table public.order_item_removals (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid,
  table_number integer,
  guest_id text,
  guest_name text,
  item_name text not null,
  quantity integer not null default 1,
  reason_code text not null,
  reason_text text,
  guest_message text not null,
  waiter_message text not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.order_item_removals (order_id, created_at desc);
alter table public.order_item_removals enable row level security;
create policy "order_item_removals_read" on public.order_item_removals for select using (true);
create policy "order_item_removals_staff_insert" on public.order_item_removals for insert to authenticated
  with check (private.order_staff(order_id));
create or replace function public.trg_order_item_removal_notify_waiter()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_waiter uuid;
begin
  select coalesce(o.waiter_id, t.waiter_id) into v_waiter
  from orders o left join tables t on t.id = o.table_id where o.id = new.order_id;
  if v_waiter is not null then
    insert into waiter_notifications (waiter_id, order_id, table_number, message, status)
    values (v_waiter, new.order_id, new.table_number, new.waiter_message, 'pending');
  end if;
  return new;
end $$;
create trigger order_item_removal_notify_waiter after insert on public.order_item_removals
  for each row execute function public.trg_order_item_removal_notify_waiter();
alter publication supabase_realtime add table public.order_item_removals;

-- Segunda migración (aplicada): precio y envío del producto quitado, para mostrarlo tachado al comensal
alter table public.order_item_removals
  add column batch_id uuid, add column menu_item_id uuid, add column unit_price numeric, add column amount numeric;

-- Tercera migración (aplicada «order_items_cancelado»): el producto cancelado NO se borra; queda con
-- order_items.status = 'cancelado', excluido de sync_order_total_amount y de recompute_order_promotions.
alter table public.order_item_removals add column order_item_id uuid;
-- (ver también las funciones sync_order_total_amount / recompute_order_promotions y los triggers
--  trg_sync_order_total_on_item_update / trg_order_items_promo_after_change, que ahora reaccionan a status)
