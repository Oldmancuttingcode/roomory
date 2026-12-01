create or replace function roomory_private.accept_invite(invite_code uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  target_unit uuid;
  invitation public.roomory_invites%rowtype;
  current_tenant uuid;
begin
  if member is null then
    raise sqlstate 'RM001' using message = 'Sign in required';
  end if;

  select i.unit_id into target_unit from public.roomory_invites i where i.code = invite_code;
  if not found then
    raise sqlstate 'RM002' using message = 'Invitation not found';
  end if;

  if roomory_private.owns_unit(target_unit) then
    raise sqlstate 'RM003' using message = 'Owner cannot accept invitation';
  end if;

  -- Take the unit lock before reading the latest invitation, like move-out does.
  select u.tenant_id into current_tenant from public.roomory_units u
    where u.id = target_unit for no key update;
  select i.* into invitation from public.roomory_invites i where i.code = invite_code for update;
  if not found then
    raise sqlstate 'RM002' using message = 'Invitation not found';
  end if;

  if invitation.used_at is not null then
    if current_tenant = member then return invitation.unit_id; end if;
    raise sqlstate 'RM004' using message = 'Invitation already used';
  end if;

  if invitation.expires_at <= clock_timestamp() then
    raise sqlstate 'RM005' using message = 'Invitation expired';
  end if;

  if current_tenant is not null and current_tenant <> member then
    raise sqlstate 'RM006' using message = 'Unit already occupied';
  end if;

  update public.roomory_units set tenant_id = member
    where id = invitation.unit_id and tenant_id is null;
  update public.roomory_invites set used_at = clock_timestamp() where code = invite_code;
  return invitation.unit_id;
end;
$$;

create index if not exists roomory_invites_unit_id_idx on public.roomory_invites (unit_id);

create or replace function roomory_private.end_tenancy(target uuid, expected_tenant uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_tenant uuid;
begin
  if auth.uid() is null or not roomory_private.owns_unit(target) then
    raise insufficient_privilege using message = 'Only the unit owner can end a tenancy';
  end if;

  select u.tenant_id into current_tenant from public.roomory_units u
    where u.id = target for no key update;
  if current_tenant is null then return; end if;
  if current_tenant is distinct from expected_tenant then
    raise sqlstate 'RM007' using message = 'The linked tenant changed';
  end if;

  update public.roomory_invites set expires_at = least(expires_at, clock_timestamp())
    where unit_id = target and used_at is null;
  update public.roomory_units set tenant_id = null where id = target;
end;
$$;

create or replace function public.roomory_end_tenancy(target uuid, expected_tenant uuid) returns void
language sql security invoker set search_path = '' as $$
  select roomory_private.end_tenancy(target, expected_tenant);
$$;

create or replace function roomory_private.check_invite_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  current_tenant uuid;
begin
  if auth.uid() is not null and not roomory_private.owns_unit(new.unit_id) then
    raise insufficient_privilege using message = 'Only the unit owner can create invitations';
  end if;
  select u.tenant_id into current_tenant from public.roomory_units u
    where u.id = new.unit_id for no key update;
  if current_tenant is not null then
    raise sqlstate 'RM006' using message = 'Unit already occupied';
  end if;
  return new;
end;
$$;

create or replace trigger roomory_check_invite_unit
before insert on public.roomory_invites
for each row execute function roomory_private.check_invite_unit();

create or replace function roomory_private.check_repair_tenancy() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_tenant uuid;
begin
  -- Owners can still work on repair requests submitted by former tenants.
  if actor is null or (tg_op = 'UPDATE' and actor <> new.tenant_id) then
    return new;
  end if;
  select u.tenant_id into current_tenant from public.roomory_units u
    where u.id = new.unit_id for share;
  if current_tenant is distinct from actor or new.tenant_id is distinct from actor then
    raise sqlstate 'RM008' using message = 'Tenancy has ended';
  end if;
  return new;
end;
$$;

create or replace trigger roomory_check_repair_tenancy
before insert or update on public.roomory_repairs
for each row execute function roomory_private.check_repair_tenancy();

revoke execute on function roomory_private.end_tenancy(uuid, uuid),
  public.roomory_end_tenancy(uuid, uuid) from public, anon;
grant execute on function roomory_private.end_tenancy(uuid, uuid),
  public.roomory_end_tenancy(uuid, uuid) to authenticated;
revoke execute on function roomory_private.check_invite_unit(),
  roomory_private.check_repair_tenancy() from public, anon, authenticated;
