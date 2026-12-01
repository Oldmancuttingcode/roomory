begin;

create table if not exists public.roomory_inspections (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  facility_id text not null check (facility_id in ('basin', 'window')),
  record_type text not null check (record_type in ('arrival', 'living', 'departure', 'issue', 'action')),
  inspected_on date not null,
  created_at timestamptz not null,
  note text not null default '',
  unchecked_parts text[] not null default '{}',
  photo_names text[] not null default '{}',
  issue_id text,
  primary key (owner_id, id),
  unique (owner_id, facility_id, id),
  foreign key (owner_id, facility_id, issue_id)
    references public.roomory_inspections (owner_id, facility_id, id),
  check ((record_type = 'action') = (issue_id is not null)),
  check (issue_id is null or issue_id <> id),
  check (record_type <> 'arrival' or cardinality(photo_names) > 0)
);

-- Existing installations also need these columns for record edits and deletions.
alter table public.roomory_inspections
  add column if not exists updated_at timestamptz,
  add column if not exists deleted_at timestamptz,
  drop constraint if exists roomory_inspections_check2,
  drop constraint if exists roomory_inspections_arrival_photo_check;
alter table public.roomory_inspections
  add constraint roomory_inspections_arrival_photo_check
    check (deleted_at is not null or record_type <> 'arrival' or cardinality(photo_names) > 0);

create or replace function public.roomory_keep_latest_inspection()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- A backup from a stale device cannot undo a deletion or replace a newer edit.
  if old.deleted_at is not null or (
    new.deleted_at is null and old.updated_at is not null
    and (new.updated_at is null or new.updated_at <= old.updated_at)
  ) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.roomory_keep_latest_inspection() from public, anon, authenticated;
drop trigger if exists roomory_keep_latest_inspection on public.roomory_inspections;
create trigger roomory_keep_latest_inspection before update on public.roomory_inspections
  for each row execute function public.roomory_keep_latest_inspection();

-- Account-specific facilities are backed up independently of their records.
create table if not exists public.roomory_facilities (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (id ~ '^custom-[a-z0-9]+-[a-z0-9]+$' and length(id) <= 64),
  space text not null check (space = btrim(space) and char_length(space) between 1 and 40),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  primary key (owner_id, id)
);
alter table public.roomory_facilities add column if not exists is_deleted boolean not null default false;
alter table public.roomory_facilities enable row level security;
revoke all on public.roomory_facilities from public, anon, authenticated;
grant select, insert on public.roomory_facilities to authenticated;
grant update (is_deleted) on public.roomory_facilities to authenticated;

drop policy if exists roomory_own_facility_select on public.roomory_facilities;
create policy roomory_own_facility_select on public.roomory_facilities
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists roomory_own_facility_insert on public.roomory_facilities;
create policy roomory_own_facility_insert on public.roomory_facilities
  for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists roomory_own_facility_mark_deleted on public.roomory_facilities;
create policy roomory_own_facility_mark_deleted on public.roomory_facilities
  for update to authenticated using (owner_id = (select auth.uid()) and not is_deleted)
  with check (owner_id = (select auth.uid()) and is_deleted);

alter table public.roomory_inspections
  drop constraint if exists roomory_inspections_facility_id_check,
  add column if not exists custom_facility_id text generated always as (
    case when facility_id like 'custom-%' then facility_id end
  ) stored;
do $$
begin
  if exists (
    select 1 from pg_catalog.pg_attrdef d join pg_catalog.pg_attribute a
      on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = 'public.roomory_inspections'::regclass and a.attname = 'custom_facility_id'
      and strpos(pg_get_expr(d.adbin, d.adrelid), 'custom-%') = 0
  ) then
    alter table public.roomory_inspections alter column custom_facility_id set expression as (
      case when facility_id like 'custom-%' then facility_id end
    );
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint where conrelid = 'public.roomory_inspections'::regclass
      and conname = 'roomory_inspections_allowed_facility_check'
  ) then
    alter table public.roomory_inspections add constraint roomory_inspections_allowed_facility_check
      check (facility_id like 'custom-%' or facility_id in
        ('basin','window','kitchen_sink','toilet','shower','entrance_door','wall_ceiling','floor'));
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint where conrelid = 'public.roomory_inspections'::regclass
      and conname = 'roomory_inspections_custom_facility_fkey'
  ) then
    alter table public.roomory_inspections add constraint roomory_inspections_custom_facility_fkey
      foreign key (owner_id, custom_facility_id) references public.roomory_facilities (owner_id, id);
  end if;
  if to_regclass('public.roomory_repairs') is not null and not exists (
    select 1 from pg_catalog.pg_constraint where conrelid = to_regclass('public.roomory_repairs')
      and conname in ('roomory_repairs_builtin_facility_check', 'roomory_repairs_facility_label_check')
  ) then
    alter table public.roomory_repairs drop constraint if exists roomory_repairs_facility_id_check;
    alter table public.roomory_repairs add constraint roomory_repairs_builtin_facility_check
      check (facility_id in ('basin','window','kitchen_sink','toilet','shower','entrance_door','wall_ceiling','floor'));
  end if;
end;
$$;
create index if not exists roomory_inspections_custom_facility_idx
  on public.roomory_inspections (owner_id, custom_facility_id) where custom_facility_id is not null;

create index if not exists roomory_inspections_facility_date_idx
  on public.roomory_inspections (owner_id, facility_id, inspected_on desc, created_at desc);
alter table public.roomory_inspections enable row level security;
revoke all on public.roomory_inspections from public, anon, authenticated;
grant select, insert, update on public.roomory_inspections to authenticated;

drop policy if exists "Roomory own record select" on public.roomory_inspections;
create policy "Roomory own record select" on public.roomory_inspections
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "Roomory own record insert" on public.roomory_inspections;
create policy "Roomory own record insert" on public.roomory_inspections
  for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "Roomory own record update" on public.roomory_inspections;
create policy "Roomory own record update" on public.roomory_inspections
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

insert into storage.buckets (id, name, public)
values ('roomory-inspection-photos', 'roomory-inspection-photos', false)
on conflict (id) do update set public = false;

drop policy if exists "Roomory own photo select" on storage.objects;
create policy "Roomory own photo select" on storage.objects
  for select to authenticated
  using (bucket_id = 'roomory-inspection-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Roomory own photo insert" on storage.objects;
create policy "Roomory own photo insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'roomory-inspection-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Roomory own photo update" on storage.objects;
create policy "Roomory own photo update" on storage.objects
  for update to authenticated
  using (bucket_id = 'roomory-inspection-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'roomory-inspection-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
