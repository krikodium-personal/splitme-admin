-- Reversión de la Fase 1 del cierre de reglas de pedidos (2026-12-09).
-- 1) Quitar las políticas nuevas y 2) restaurar las anteriores, 3) devolver los permisos a anon.
-- Ejecutar completo en el SQL Editor / migración si el recorrido real falla.

-- 1) políticas nuevas
drop policy if exists orders_anon_insert_v2 on public.orders;
drop policy if exists orders_anon_update_v2 on public.orders;
drop policy if exists orders_staff_all on public.orders;
drop policy if exists orders_manager_delete on public.orders;
drop policy if exists order_items_anon_insert_v2 on public.order_items;
drop policy if exists order_items_anon_update_v2 on public.order_items;
drop policy if exists order_items_anon_delete_v2 on public.order_items;
drop policy if exists order_items_staff_all on public.order_items;
drop policy if exists order_guests_anon_insert_v2 on public.order_guests;
drop policy if exists order_guests_anon_update_v2 on public.order_guests;
drop policy if exists order_guests_staff_all on public.order_guests;
drop policy if exists order_batches_anon_insert_v2 on public.order_batches;
drop policy if exists order_batches_anon_delete_v2 on public.order_batches;
drop policy if exists order_batches_staff_all on public.order_batches;
drop policy if exists waiter_notifications_anon_insert_v2 on public.waiter_notifications;
drop policy if exists waiter_notifications_staff_update on public.waiter_notifications;

-- 2) políticas anteriores
create policy "Acceso total order_batches" on public.order_batches as PERMISSIVE for ALL to anon, authenticated using (true) with check (true);
create policy order_batches_anon_insert on public.order_batches as PERMISSIVE for INSERT to public with check (true);
create policy order_batches_anon_update on public.order_batches as PERMISSIVE for UPDATE to public using (true) with check (true);
create policy "Allow authenticated users to update paid field" on public.order_guests as PERMISSIVE for UPDATE to authenticated using (true) with check (true);
create policy "Allow insert access to order guests" on public.order_guests as PERMISSIVE for INSERT to public with check (true);
create policy "Allow update access to order guests" on public.order_guests as PERMISSIVE for UPDATE to public using (true) with check (true);
create policy order_guests_anon_insert on public.order_guests as PERMISSIVE for INSERT to public with check (true);
create policy order_guests_anon_update on public.order_guests as PERMISSIVE for UPDATE to public using (true) with check (true);
create policy "Allow delete access to order items" on public.order_items as PERMISSIVE for DELETE to public using (true);
create policy "Allow insert access to order items" on public.order_items as PERMISSIVE for INSERT to public with check (true);
create policy "Allow update access to order items" on public.order_items as PERMISSIVE for UPDATE to public using (true) with check (true);
create policy "Allow update elegido to pedido on order_items" on public.order_items as PERMISSIVE for UPDATE to public using (((status)::text = 'elegido'::text)) with check (((status)::text = 'pedido'::text));
create policy "Comensales pueden agregar platos al pedido" on public.order_items as PERMISSIVE for INSERT to anon with check (true);
create policy "Comensales pueden actualizar su orden" on public.orders as PERMISSIVE for UPDATE to anon using ((status <> 'PAGADO'::text)) with check ((status <> 'PAGADO'::text));
create policy "Comensales pueden crear pedidos" on public.orders as PERMISSIVE for INSERT to anon with check (true);
create policy orders_anon_insert on public.orders as PERMISSIVE for INSERT to public with check (true);
create policy orders_anon_update on public.orders as PERMISSIVE for UPDATE to public using (true) with check (true);
create policy "Allow insert waiter notifications" on public.waiter_notifications as PERMISSIVE for INSERT to public with check (true);
create policy "Allow update waiter notifications" on public.waiter_notifications as PERMISSIVE for UPDATE to public using (true) with check (true);

-- 3) permisos de tabla para anon
grant insert, update, delete on public.orders, public.order_items, public.order_batches, public.order_guests, public.waiter_notifications to anon;
