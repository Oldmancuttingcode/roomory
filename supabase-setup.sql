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
