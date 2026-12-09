# Diseño: cierre de las reglas públicas de pedidos

Estado: **Fase 1 aplicada** (migración `fase1_cerrar_reglas_pedidos`, 2026-12-09); Fases 2 y 3 pendientes. Reversión: `docs/rollback-politicas-pedidos.sql`. Base: Supabase `hqaiuywzklrwywdhmqxw`.

## 1. Qué se puede hacer hoy sin iniciar sesión

Con solo la clave pública (la que viaja en la app de comensales), cualquiera puede:

| Tabla | Hoy | Consecuencia |
|---|---|---|
| `orders` | actualizar cualquier columna de cualquier pedido (`orders_anon_update`, `using true`) | marcar un pedido como CERRADO/PAGADO, cambiar `total_amount`, descuentos, `restaurant_id`, `table_id` |
| `order_items` | insertar, actualizar y borrar cualquier ítem (`using true`) | poner `unit_price` en 0, borrar los ítems de otra mesa, mover ítems entre pedidos |
| `order_guests` | insertar y actualizar cualquiera, incluido `paid` y `payment_id` | marcarse como pagado sin pagar |
| `order_batches` | todo (`Acceso total order_batches`, `using true`) | cambiar el estado de un envío de cocina |
| `waiter_notifications` | insertar y actualizar | marcar avisos de otros como leídos, o inundar a un mesero |
| `order_guest_charges` | ya acotado a cargos `pending` de pedidos abiertos | bien, pero ver 2.3 |
| Lecturas | `orders`, `order_items`, `order_guests`, `order_batches`, `waiter_notifications` legibles por todos | se listan los pedidos y los nombres de comensales de todos los locales |

Dos datos agravan el cuadro:

- **El precio lo manda el cliente.** El trigger `trg_order_items_promo_before_insert` hace `unit_price := coalesce(new.unit_price, v_base)`: si el cliente envía precio, se respeta. En actualizaciones, el trigger conserva el precio que el cliente envíe.
- **La app de comensales escribe estados de pago.** En `App.tsx` (alrededor de las líneas 1939–2016) inserta en `payments`, marca el cargo como `paid` y pone `order_guests.paid = true` desde el navegador, además del flujo del servidor (`mercadopago-pay`, webhook).

Además hay políticas duplicadas (hasta tres por operación con nombres distintos), así que quitar una no basta.

## 2. Modelo propuesto

### 2.1 Quién es quién

No hay login de comensal y no se agrega (el flujo es QR de mesa → anónimo). La confianza se apoya en **capacidades**: el `order_id` y el `guest_id` son UUID aleatorios que ya viajan en la URL y en el almacenamiento del dispositivo; quien los tiene opera esa mesa. Es el mismo supuesto que hoy en la práctica, pero hay que hacerlo cumplir en la base:

- `anon` solo puede tocar **columnas concretas** (permisos por columna) de **filas de pedidos abiertos**.
- Todo lo que sea dinero o estado de cierre lo escribe **el servidor** (funciones `security definer`, funciones edge con service role) o un usuario autenticado del local.
- `authenticated` (meseros y administradores) opera por local con `private.is_waiter_or_manager(restaurant_id)` / `private.can_manage_restaurant(restaurant_id)`, igual que en `waiters`, `tables` y `payment_configs`.

### 2.2 Regla común de fila

Todo permiso de `anon` incluye "el pedido está abierto":
`upper(coalesce(o.status,'ABIERTO')) not in ('PAGADO','CERRADO','CANCELADO')`
(ya se usa así en `order_guest_charges`).

### 2.3 Permisos por tabla (objetivo)

**`orders`**
- INSERT anon: `status = 'ABIERTO'`, `total_amount = 0`, `discount_*` y `bill_promotion_id` nulos, y la mesa pertenece al local indicado (`exists tables t where t.id = table_id and t.restaurant_id = restaurant_id`).
- UPDATE anon: solo `guest_count`, `guest_name`, `has_updates`, en pedidos abiertos. Sin DELETE.
- UPDATE authenticated: meseros/administradores del local (cierre vía `close_order_as_cerrado`, que ya es `security definer`).
- `total_amount`, `status`, descuentos: solo triggers del servidor y esas funciones.

**`order_items`**
- INSERT anon: pedido abierto, `status = 'elegido'`, `batch_id is null`, `menu_item_id` pertenece al mismo local/cadena del pedido.
- UPDATE anon: columnas `quantity, notes, extras, removed_ingredients, variant_selections, batch_id, status, item_rating`; con transiciones válidas `elegido → pedido` y `pedido → elegido` (ya existe una política para eso).
- DELETE anon: solo ítems en `elegido` o `pedido` de pedidos abiertos (el comensal que quita un plato).
- **`unit_price`, `list_unit_price`, `price`, `promotion_id`: sin permiso para `anon`** (ver Fase 2).

**`order_guests`**
- INSERT anon: `paid = false`, `payment_id is null`, pedido abierto.
- UPDATE anon: solo `name`, `individual_amount`, `payment_method`. **Nunca** `paid` ni `payment_id`.
- `paid` lo escribe `waiter_mark_guest_paid`, `pay_full_account`, el webhook o `mercadopago-pay`.

**`order_batches`**
- INSERT anon: estados iniciales (`CREADO`, `ENVIADO`).
- UPDATE/DELETE anon: ninguno, salvo el borrado de un envío vacío que hoy hace la app (se resuelve con una función `guest_cancel_empty_batch(batch_id)`). Los meseros avanzan el estado como usuarios autenticados.

**`waiter_notifications`**
- INSERT anon: `status = 'pending'` y el `order_id` existe y está abierto.
- UPDATE: solo autenticados del local (meseros).
- SELECT anon: se quita si la app de comensales no la lee (por verificar).

**`order_guest_charges`**: se mantiene; se agrega el requisito de que `guest_id` pertenezca a ese `order_id` (ya está) y se quita DELETE si no se usa.

## 3. Fases

### Fase 1 — Solo base de datos (sin tocar las apps)
Objetivo: cerrar `paid`, `status`, `total_amount`, mover ítems entre pedidos, tocar pedidos ajenos cerrados.

1. Guardar copia de las políticas actuales (`pg_policies`) en `docs/rollback-politicas-pedidos.sql` antes de empezar.
2. Quitar las políticas duplicadas y las `using true` de escritura en las 5 tablas.
3. Crear las políticas de 2.3 y `revoke` + `grant (columnas)` para `anon`.
4. Verificar que todos los triggers que escriben en estas tablas son `security definer` (ya lo son salvo `order_batches` y `guest-payment-selected-push`, que hay que revisar: si son invoker y escriben a otra tabla, pasarlos a `security definer`).
5. Probar con la matriz del apartado 4 y un pedido real de punta a punta (comensal → cocina → pago en efectivo → cierre por mesero, y pago con Mercado Pago en sandbox).

Riesgo principal: el comensal que hoy escribe `unit_price` o `paid` desde la app. En esta fase se **mantiene** el permiso de escribir `unit_price` en `order_items` (para no romper variantes y extras) y se cierra el resto. Por eso la Fase 1 no resuelve la manipulación de precio.

### Fase 2 — Precios y pagos en el servidor (cambia las apps)
1. **Precio**: el trigger `before insert/update` calcula `unit_price` = precio base del plato (override del local si aplica) + extras + variantes, ignorando lo que mande el cliente. Se revoca `unit_price` a `anon`. La app de comensales deja de enviarlo (sigue mostrando su estimación local).
2. **Pagos**: eliminar de `App.tsx` los `insert` en `payments`, las marcas `paid = true` y `charge.status = 'paid'` hechas desde el navegador. La confirmación la hace `mercadopago-pay`/webhook (service role) y `waiter_mark_guest_paid` para efectivo/transferencia. La app solo espera el cambio por Realtime.
3. Probar sandbox de Mercado Pago: tarjeta aprobada, rechazada, y pago dividido entre dos comensales.

### Fase 3 — Lecturas (opcional, decisión de producto)
Hoy `anon` lee todos los pedidos. Filtrar por pedido no es directo: Realtime no envía cabeceras, así que una política "solo si conozco el `order_id`" rompería la sincronización entre dispositivos. Alternativas:
- **A (recomendada por ahora):** dejar la lectura como está y reducir lo que expone (no hay email ni teléfono de comensales; solo nombre, platos e importes). Se documenta como riesgo aceptado.
- **B:** reemplazar Realtime por canales de Broadcast con topic = `order_id` (capacidad) y funciones `guest_order_snapshot(order_id)`; después se quita la lectura pública. Es la que de verdad cierra la lista, pero reescribe la sincronización (4 canales en `App.tsx`).

## 4. Matriz de pruebas (se ejecuta antes y después de cada fase)

Con datos temporales (como en `waiters`, `payment_configs` y menú), una cadena con dos locales:

1. Sin sesión: crear pedido con `total_amount = 500`, o con `status = 'CERRADO'` → debe fallar.
2. Sin sesión: actualizar `orders.status`, `total_amount`, `restaurant_id`, `table_id` → fallar.
3. Sin sesión: `order_guests.paid = true` → fallar. Cambiar `name` → pasar.
4. Sin sesión: insertar ítem con `unit_price = 0` → fallar (desde Fase 2); mover un ítem a otro pedido → fallar.
5. Sin sesión: borrar ítem en `elegido` de pedido abierto → pasar; borrar ítem `servido` o de pedido cerrado → fallar.
6. Sin sesión: cualquier escritura sobre un pedido CERRADO → fallar.
7. Mesero del local A: avanzar envío, marcar pagado en efectivo, cerrar mesa → pasar; mismo sobre local B → fallar.
8. Administrador de local y de cadena: lectura y gestión por su ámbito.
9. Recorrido real: comensal pide, envía, paga (efectivo y Mercado Pago sandbox), mesero cierra.

## 5. Reversión

Cada fase es una migración con su script inverso (re-crear las políticas guardadas en el paso 1). Si el recorrido real falla, se restauran las políticas y se corrige antes de reintentar. Fase 2 se despliega primero en las apps (compatibles con ambos modos) y después se retira el permiso en la base, igual que se hizo con `waiters`.

## 6. Decisiones que necesito de ti

1. ¿Aceptas el modelo de "enlace con identificadores aleatorios" (sin login de comensal)? Todo el diseño parte de ahí.
2. ¿Ejecuto la **Fase 1** ahora y dejo la 2 para después? La 1 no toca las apps; la 2 sí y exige probar Mercado Pago.
3. Para la Fase 3, ¿aceptas el riesgo de la opción A por ahora?

## 7. Por verificar antes de implementar

- Qué lee `anon` de `waiter_notifications` y `order_batches` en la app de comensales (si nada, se quita la lectura).
- Si `guest-payment-selected-push` y el trigger de `order_batches` corren con los permisos de quien escribe.
- Si la app de meseros escribe columnas de `orders` o `order_items` que `anon` no necesita (para no recortarlas a los meseros por error; ellos van por `authenticated`).

## 8. Resultado de la Fase 1 (2026-12-09)

Aplicada tal como se diseñó, con estas precisiones:
- Se confirmó que la app de comensales **no escribe** `order_guests.individual_amount`, por lo que no se concedió; tampoco `orders.status`/`total_amount` después de crear el pedido.
- `unit_price` se mantiene escribible para `anon` (Fase 2 lo cierra).
- Ayudantes en el esquema `private`: `order_is_open`, `order_staff`, `waiter_staff`, `item_in_order_scope`, `table_in_restaurant`, `batch_is_empty`.
- Meseros y administradores operan con `private.is_waiter_or_manager`; los administradores de local/cadena y el super admin siguen igual.
- Se mantuvo la lectura pública de las 5 tablas (Fase 3).

Pruebas: 43 comprobaciones por REST (flujo legítimo del comensal, 19 ataques sin sesión, mesero del local y de otro local, pedido cerrado) y un recorrido completo con las apps reales (comensal crea pedido, agrega plato, envía a cocina, elige efectivo; mesero marca pagado, avanza el envío a servido y cierra la mesa).

Pendiente detectado: el aviso «Avisar al mesero» del pago en efectivo no creó fila en `waiter_notifications` (la inserción por REST sí funciona); conviene revisar si ese botón debía generarla. Y la confirmación de pago hecha desde el navegador (`payments` / `paid = true`) ya no tenía efecto porque `payments` no admite escritura de comensales: se retira en la Fase 2.
