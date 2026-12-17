-- =====================================================================
--  GEOPORTAL ECUADOR · Paso 3: seguridad (RLS) y usuarios
--  En el navegador SOLO va la clave publicable (sb_publishable_... / anon).
--  La clave secreta (sb_secret_... / service_role) y la contraseña de la base
--  NUNCA van en el código ni en GitHub.
-- =====================================================================

alter table public.provincia        enable row level security;
alter table public.canton           enable row level security;
alter table public.parroquia        enable row level security;
alter table public.red_vial_estatal enable row level security;
alter table public.aportes          enable row level security;
alter table public.visitas          enable row level security;   -- sin políticas: solo vía funciones
alter table public.perfiles         enable row level security;

-- Capas oficiales: lectura pública, sin escritura con la clave pública
do $$ declare t text; begin
  foreach t in array array['provincia','canton','parroquia','red_vial_estatal'] loop
    execute format('drop policy if exists "lectura publica" on public.%I', t);
    execute format('create policy "lectura publica" on public.%I for select to anon, authenticated using (true)', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
end $$;
grant select on public.parroquia_vias, public.capas_web to anon, authenticated;   -- vuelve a ejecutar este archivo después del 02

-- Aportes: todos leen; cualquiera (sin sesión) registra SOLO mediante la función
-- registrar_aporte (valida y limita el ritmo); solo el rol admin borra.
drop policy if exists "lectura publica" on public.aportes;
create policy "lectura publica" on public.aportes for select to anon, authenticated using (true);
drop policy if exists "insertar con sesion" on public.aportes;   -- versión anterior

drop policy if exists "admin borra" on public.aportes;
create policy "admin borra" on public.aportes for delete to authenticated
  using (exists (select 1 from public.perfiles where id = auth.uid() and rol = 'admin'));

revoke insert, update on public.aportes from anon, authenticated;
grant select on public.aportes to anon, authenticated;
grant delete on public.aportes to authenticated;

-- Perfiles: cada usuario ve el suyo
drop policy if exists "ver mi perfil" on public.perfiles;
create policy "ver mi perfil" on public.perfiles for select to authenticated using (id = auth.uid());
grant select on public.perfiles to authenticated;

-- =====================================================================
--  CREAR USUARIOS DEL LOGIN (usuario + contraseña)
--  1. Supabase > Authentication > Sign In / Providers > Email: desactiva
--     "Allow new users to sign up" (solo tú creas cuentas) y "Confirm email".
--  2. Authentication > Users > Add user > Create new user:
--        Email:    <usuario>@geoportal.local   (p. ej. jrevelo@geoportal.local)
--        Password: una contraseña segura,  marca "Auto Confirm User".
--     En el geoportal se ingresa solo "<usuario>" y la contraseña.
--  3. Registra su perfil y rol (cambia el correo):
--
--  insert into public.perfiles (id, usuario, nombre, rol)
--  select id, split_part(email, '@', 1), 'Nombre Apellido', 'admin'
--  from auth.users where email = 'jrevelo@geoportal.local';
-- =====================================================================
