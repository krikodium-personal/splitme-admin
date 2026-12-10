-- Roles: super_admin, chain_admin (administrador del restaurante), branch_admin (administrador de local),
-- viewer (solo lectura). Aplicada en producción como tres migraciones:
-- roles_enum_and_user_branches, roles_functions_and_policies y drop_restaurant_compat.

alter type public.user_role add value if not exists 'chain_admin';
alter type public.user_role add value if not exists 'viewer';

-- Un administrador de local puede tener varios locales; un perfil de solo lectura puede limitarse a algunos.
create table if not exists public.profile_branches (
  user_id uuid not null references public.profiles(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, branch_id)
);
create index if not exists profile_branches_branch_idx on public.profile_branches(branch_id);
alter table public.profile_branches enable row level security;
insert into public.profile_branches (user_id, branch_id)
select id, branch_id from public.profiles where role = 'branch_admin' and branch_id is not null
on conflict do nothing;

-- Regla de permisos:
--   escribir = super_admin, chain_admin de la cadena, branch_admin del local (principal o en profile_branches)
--   ver      = lo anterior + viewer de la cadena (todos los locales, o solo los de profile_branches)
-- Funciones en el esquema private: can_manage_branch, can_view_branch, is_chain_admin, can_manage_chain,
-- can_manage_order, can_view_order, chain_admin_sees_profile.
-- Las políticas que miraban profiles.branch_id directamente (menu_section_headers, order_guest_charges,
-- payments, promotions, reviews_archive, variant_*, dashboard_*, branches) pasan a usar esas funciones.
-- branches: crear y borrar locales = private.can_manage_chain(chain_id) (super_admin o chain_admin).
-- La edge function manage-user crea, edita y borra usuarios validando el alcance de quien llama.
