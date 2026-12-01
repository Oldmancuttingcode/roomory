begin;

create schema if not exists roomory_private;
revoke all on schema roomory_private from public;
grant usage on schema roomory_private to authenticated;

create table public.roomory_buildings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null check (char_length(trim(name)) between 1 and 80)
);
create table public.roomory_units (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.roomory_buildings(id),
  label text not null check (char_length(trim(label)) between 1 and 40),
  tenant_id uuid references auth.users(id),
  unique (building_id, label)
);
create table public.roomory_unit_management (
  unit_id uuid primary key references public.roomory_units(id),
  status text not null default 'normal' check (status in ('normal','attention','maintenance')),
  note text not null default '' check (char_length(note) <= 1600),
  updated_at timestamptz not null default now()
);
create table public.roomory_invites (
  code uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.roomory_units(id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_at timestamptz
);
create table public.roomory_notices (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.roomory_buildings(id),
  title text not null check (char_length(trim(title)) between 1 and 100),
  body text not null check (char_length(trim(body)) between 1 and 1600),
  created_at timestamptz not null default now()
);
create table public.roomory_repairs (
  id uuid primary key,
  unit_id uuid not null references public.roomory_units(id),
  tenant_id uuid not null default auth.uid() references auth.users(id),
  facility_id text not null constraint roomory_repairs_builtin_facility_check
    check (facility_id in ('basin','window','kitchen_sink','toilet','shower','entrance_door','wall_ceiling','floor')),
  description text not null check (char_length(trim(description)) between 1 and 1600),
  photos text[] not null default '{}' check (cardinality(photos) <= 12),
  status text not null default 'received' check (status in ('received','in_progress','done','confirmed')),
  visit_at timestamptz,
  action_note text not null default '' check (char_length(action_note) <= 1600),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.roomory_buildings(owner_id);
create index on public.roomory_units(tenant_id);
create index on public.roomory_notices(building_id, created_at desc);
create index on public.roomory_repairs(unit_id, created_at desc);
create index on public.roomory_repairs(tenant_id);

create function roomory_private.owns_building(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.roomory_buildings where id=target and owner_id=(select auth.uid()));
$$;
create function roomory_private.owns_unit(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.roomory_units u join public.roomory_buildings b on b.id=u.building_id
    where u.id=target and b.owner_id=(select auth.uid()));
$$;
create function roomory_private.belongs_to_building(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.roomory_units where building_id=target and tenant_id=(select auth.uid()));
$$;

alter table public.roomory_buildings enable row level security;
alter table public.roomory_units enable row level security;
alter table public.roomory_unit_management enable row level security;
alter table public.roomory_invites enable row level security;
alter table public.roomory_notices enable row level security;
alter table public.roomory_repairs enable row level security;
revoke all on public.roomory_buildings, public.roomory_units, public.roomory_unit_management,
  public.roomory_invites, public.roomory_notices, public.roomory_repairs from public, anon, authenticated;
grant select on public.roomory_buildings, public.roomory_units, public.roomory_unit_management,
  public.roomory_invites, public.roomory_notices, public.roomory_repairs to authenticated;
grant insert(name) on public.roomory_buildings to authenticated;
grant insert(building_id,label) on public.roomory_units to authenticated;
grant insert(unit_id) on public.roomory_invites to authenticated;
grant insert(building_id,title,body) on public.roomory_notices to authenticated;
grant insert(unit_id,status,note,updated_at), update(unit_id,status,note,updated_at) on public.roomory_unit_management to authenticated;
grant insert(id,unit_id,facility_id,description,photos) on public.roomory_repairs to authenticated;

create policy roomory_building_read on public.roomory_buildings for select to authenticated
  using (owner_id=(select auth.uid()) or roomory_private.belongs_to_building(id));
create policy roomory_building_create on public.roomory_buildings for insert to authenticated
  with check (owner_id=(select auth.uid()));
create policy roomory_unit_read on public.roomory_units for select to authenticated
  using (tenant_id=(select auth.uid()) or roomory_private.owns_building(building_id));
create policy roomory_unit_create on public.roomory_units for insert to authenticated
  with check (roomory_private.owns_building(building_id) and tenant_id is null);
create policy roomory_management_read on public.roomory_unit_management for select to authenticated
  using (roomory_private.owns_unit(unit_id));
create policy roomory_management_create on public.roomory_unit_management for insert to authenticated
  with check (roomory_private.owns_unit(unit_id));
create policy roomory_management_change on public.roomory_unit_management for update to authenticated
  using (roomory_private.owns_unit(unit_id)) with check (roomory_private.owns_unit(unit_id));
create policy roomory_invite_read on public.roomory_invites for select to authenticated
  using (roomory_private.owns_unit(unit_id));
create policy roomory_invite_create on public.roomory_invites for insert to authenticated
  with check (roomory_private.owns_unit(unit_id));
create policy roomory_notice_read on public.roomory_notices for select to authenticated
  using (roomory_private.owns_building(building_id) or roomory_private.belongs_to_building(building_id));
create policy roomory_notice_create on public.roomory_notices for insert to authenticated
  with check (roomory_private.owns_building(building_id));
create policy roomory_repair_read on public.roomory_repairs for select to authenticated
  using (tenant_id=(select auth.uid()) or roomory_private.owns_unit(unit_id));
create policy roomory_repair_create on public.roomory_repairs for insert to authenticated
  with check (tenant_id=(select auth.uid()) and exists
    (select 1 from public.roomory_units u where u.id=unit_id and u.tenant_id=(select auth.uid())));

create function roomory_private.accept_invite(invite_code uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  target uuid;
begin
  if member is null then raise exception 'Sign in required'; end if;
  select i.unit_id into target from public.roomory_invites i
    where i.code=invite_code and i.used_at is null and i.expires_at>now() for update;
  if target is null or roomory_private.owns_unit(target) then raise exception 'Invalid invitation'; end if;
  update public.roomory_units set tenant_id=member where id=target and tenant_id is null;
  if not found then raise exception 'Unit already occupied'; end if;
  update public.roomory_invites set used_at=now() where code=invite_code;
  return target;
end;
$$;

create function roomory_private.change_repair(target uuid, next_status text, planned_visit timestamptz, note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  item public.roomory_repairs%rowtype;
begin
  if actor is null then raise exception 'Sign in required'; end if;
  select * into item from public.roomory_repairs where id=target for update;
  if not found then raise exception 'Repair unavailable'; end if;
  if roomory_private.owns_unit(item.unit_id) then
    if item.status not in ('received','in_progress') or next_status not in ('in_progress','done') then
      raise exception 'Invalid repair transition';
    end if;
    if next_status='done' and char_length(trim(coalesce(note,'')))=0 then raise exception 'Add an action note'; end if;
    update public.roomory_repairs set status=next_status, visit_at=planned_visit,
      action_note=trim(coalesce(note,'')), updated_at=now() where id=target;
  elsif item.tenant_id=actor then
    if item.status<>'done' or next_status not in ('confirmed','received') then raise exception 'Invalid repair transition'; end if;
    update public.roomory_repairs set status=next_status, updated_at=now() where id=target;
  else raise exception 'Repair unavailable';
  end if;
end;
$$;

create function public.roomory_accept_invite(invite_code uuid) returns uuid
language sql security invoker set search_path = '' as $$
  select roomory_private.accept_invite(invite_code);
$$;
create function public.roomory_change_repair(target uuid, next_status text, planned_visit timestamptz default null, note text default '') returns void
language sql security invoker set search_path = '' as $$
  select roomory_private.change_repair(target,next_status,planned_visit,note);
$$;
revoke execute on all functions in schema roomory_private from public, anon;
grant execute on all functions in schema roomory_private to authenticated;
revoke execute on function public.roomory_accept_invite(uuid), public.roomory_change_repair(uuid,text,timestamptz,text) from public, anon;
grant execute on function public.roomory_accept_invite(uuid), public.roomory_change_repair(uuid,text,timestamptz,text) to authenticated;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('roomory-repair-photos','roomory-repair-photos',false,20971520,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','image/gif','image/avif','image/bmp']);
create policy roomory_shared_photo_create on storage.objects for insert to authenticated
  with check (bucket_id='roomory-repair-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy roomory_shared_photo_read on storage.objects for select to authenticated
  using (bucket_id='roomory-repair-photos' and (
    (storage.foldername(name))[1]=(select auth.uid())::text or exists (
      select 1 from public.roomory_repairs r where r.id::text=(storage.foldername(name))[2]
        and r.tenant_id::text=(storage.foldername(name))[1]
        and storage.objects.name=any(r.photos) and roomory_private.owns_unit(r.unit_id)
    )
  ));

commit;
