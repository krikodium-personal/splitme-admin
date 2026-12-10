-- Renombra el vocabulario del modelo: restaurants → branches (locales). Las cadenas siguen siendo chains.
--   tabla restaurants → branches, restaurant_floor_plans → branch_floor_plans, restaurant_stats → branch_stats
--   columna restaurant_id → branch_id (en todas las tablas y vistas)
--   rol restaurant_admin → branch_admin
--   funciones/parámetros que llevan «restaurant» en el nombre
-- Renombrar tablas/columnas actualiza solo las reglas de acceso, claves e índices; el código de las funciones se guarda
-- como texto, por eso se reescribe acá. Se conservan permisos (GRANT) de las funciones que hay que recrear.
-- «restaurant_rating» y «avg_restaurant» NO se tocan: son la calificación del lugar, no una referencia al local.

do $mig$
declare
  r record;
  def text;
  newdef text;
  oldargs text;
  sig text;
  acl aclitem[];
  ac record;
  nuevo text;
  newoid oid;
begin
  -- 1. Tablas y vistas
  for r in
    select c.oid, c.relname, c.relkind from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p')
      and c.relname in ('restaurants','restaurant_floor_plans','restaurant_stats')
  loop
    nuevo := case r.relname when 'restaurants' then 'branches' when 'restaurant_floor_plans' then 'branch_floor_plans' else 'branch_stats' end;
    if r.relkind in ('v') then execute format('alter view public.%I rename to %I', r.relname, nuevo);
    elsif r.relkind = 'm' then execute format('alter materialized view public.%I rename to %I', r.relname, nuevo);
    else execute format('alter table public.%I rename to %I', r.relname, nuevo);
    end if;
  end loop;

  -- 2. Columna restaurant_id → branch_id (tablas y vistas)
  for r in
    select c.relname, c.relkind from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    where c.relnamespace = 'public'::regnamespace and a.attname = 'restaurant_id' and not a.attisdropped
      and c.relkind in ('r','p','v','m')
  loop
    if r.relkind = 'v' then execute format('alter view public.%I rename column restaurant_id to branch_id', r.relname);
    elsif r.relkind = 'm' then execute format('alter materialized view public.%I rename column restaurant_id to branch_id', r.relname);
    else execute format('alter table public.%I rename column restaurant_id to branch_id', r.relname);
    end if;
  end loop;

  -- 3. Nombres de constraints e índices (solo estética: mantiene el nombre coherente con la tabla)
  for r in
    select c.conname, t.relname as tabla from pg_constraint c join pg_class t on t.oid = c.conrelid
    where c.connamespace = 'public'::regnamespace and t.relkind in ('r','p')
      and c.conname ~ 'restaurant' and c.conname !~ 'restaurant_rating'
  loop
    nuevo := replace(replace(replace(replace(r.conname, 'restaurant_floor_plans', 'branch_floor_plans'), 'restaurant_stats', 'branch_stats'), 'restaurants', 'branches'), 'restaurant_id', 'branch_id');
    if nuevo <> r.conname then
      execute format('alter table public.%I rename constraint %I to %I', r.tabla, r.conname, nuevo);
    end if;
  end loop;
  for r in
    select i.relname from pg_class i join pg_index x on x.indexrelid = i.oid
    where i.relnamespace = 'public'::regnamespace and i.relkind = 'i' and i.relname ~ 'restaurant' and i.relname !~ 'restaurant_rating'
      and not exists (select 1 from pg_constraint k where k.conindid = i.oid)
  loop
    nuevo := replace(replace(replace(replace(r.relname, 'restaurant_floor_plans', 'branch_floor_plans'), 'restaurant_stats', 'branch_stats'), 'restaurants', 'branches'), 'restaurant_id', 'branch_id');
    if nuevo <> r.relname then execute format('alter index public.%I rename to %I', r.relname, nuevo); end if;
  end loop;
  alter trigger trg_restaurants_ensure_chain on public.branches rename to trg_branches_ensure_chain;

  -- 4. Rol
  alter type public.user_role rename value 'restaurant_admin' to 'branch_admin';

  -- 5. Funciones: primero los nombres (las reglas y triggers las siguen por OID)
  for r in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','private') and p.prokind = 'f' and p.proname ~ 'restaurant'
  loop
    nuevo := replace(replace(replace(replace(replace(r.proname,
      'restaurants_ensure_chain', 'branches_ensure_chain'),
      'fill_chain_from_restaurant', 'fill_chain_from_branch'),
      'generate_restaurant_code', 'generate_branch_code'),
      'can_manage_restaurant', 'can_manage_branch'),
      'table_in_restaurant', 'table_in_branch');
    execute format('alter function %I.%I(%s) rename to %I', r.nspname, r.proname, r.args, nuevo);
  end loop;

  -- 6. Funciones: reescribir el código
  for r in
    select p.oid, n.oid as nspoid, n.nspname, p.proname, p.proacl, p.proargtypes
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','private') and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ~ 'restaurant_id|restaurants|restaurant_admin|restaurant_floor_plans|restaurant_stats|can_manage_restaurant|table_in_restaurant|restaurants_ensure_chain|fill_chain_from_restaurant|generate_restaurant_code'
  loop
    def := pg_get_functiondef(r.oid);
    oldargs := pg_get_function_arguments(r.oid);
    newdef := def;
    newdef := replace(newdef, 'restaurant_floor_plans', 'branch_floor_plans');
    newdef := replace(newdef, 'restaurant_stats', 'branch_stats');
    newdef := replace(newdef, 'restaurants_ensure_chain', 'branches_ensure_chain');
    newdef := replace(newdef, 'fill_chain_from_restaurant', 'fill_chain_from_branch');
    newdef := replace(newdef, 'generate_restaurant_code', 'generate_branch_code');
    newdef := replace(newdef, 'can_manage_restaurant', 'can_manage_branch');
    newdef := replace(newdef, 'table_in_restaurant', 'table_in_branch');
    newdef := replace(newdef, 'restaurant_id', 'branch_id');
    newdef := replace(newdef, 'restaurant_admin', 'branch_admin');
    newdef := replace(newdef, 'restaurants', 'branches');
    if newdef = def then continue; end if;

    if oldargs ~ 'restaurant' or pg_get_function_result(r.oid) ~ 'restaurant' then
      -- Cambian los nombres de los parámetros: no se puede reemplazar, hay que recrear (y repetir los permisos)
      acl := r.proacl;
      execute format('drop function %I.%I(%s)', r.nspname, r.proname, pg_get_function_identity_arguments(r.oid));
      execute newdef;
      select p.oid into newoid from pg_proc p
        where p.pronamespace = r.nspoid and p.proname = r.proname and p.proargtypes = r.proargtypes;
      if acl is not null then
        execute format('revoke all on function %s from public, anon, authenticated, service_role', newoid::regprocedure);
        for ac in select * from aclexplode(acl) loop
          execute format('grant %s on function %s to %s', ac.privilege_type, newoid::regprocedure,
            case when ac.grantee = 0 then 'public' else (select quote_ident(rolname) from pg_roles where oid = ac.grantee) end);
        end loop;
      end if;
    else
      execute newdef;
    end if;
  end loop;
end
$mig$;
