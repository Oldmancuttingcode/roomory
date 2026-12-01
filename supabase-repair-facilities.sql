begin;

alter table public.roomory_repairs add column if not exists facility_label text;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.roomory_repairs'::regclass and conname = 'roomory_repairs_facility_label_check'
  ) then
    alter table public.roomory_repairs add constraint roomory_repairs_facility_label_check check (
      (facility_id in ('basin','window','kitchen_sink','toilet','shower','entrance_door','wall_ceiling','floor')
        and facility_label is null)
      or
      (facility_id ~ '^custom-[a-z0-9]+-[a-z0-9]+$' and char_length(facility_id) <= 64
        and facility_label is not null and facility_label = btrim(facility_label)
        and char_length(facility_label) between 1 and 83)
    );
  end if;
end;
$$;

alter table public.roomory_repairs
  drop constraint if exists roomory_repairs_builtin_facility_check,
  drop constraint if exists roomory_repairs_facility_id_check;
grant insert(facility_label) on public.roomory_repairs to authenticated;
notify pgrst, 'reload schema';

commit;
