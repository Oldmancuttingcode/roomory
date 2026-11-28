create or replace function roomory_private.accept_invite(invite_code uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  invitation public.roomory_invites%rowtype;
  current_tenant uuid;
begin
  if member is null then
    raise sqlstate 'RM001' using message = 'Sign in required';
  end if;

  select i.* into invitation from public.roomory_invites i
    where i.code = invite_code for update;
  if not found then
    raise sqlstate 'RM002' using message = 'Invitation not found';
  end if;

  if roomory_private.owns_unit(invitation.unit_id) then
    raise sqlstate 'RM003' using message = 'Owner cannot accept invitation';
  end if;

  -- Serialize acceptance even when two codes point to the same unit.
  select u.tenant_id into current_tenant from public.roomory_units u
    where u.id = invitation.unit_id for update;

  if invitation.used_at is not null then
    if current_tenant = member then return invitation.unit_id; end if;
    raise sqlstate 'RM004' using message = 'Invitation already used';
  end if;

  if invitation.expires_at <= now() then
    raise sqlstate 'RM005' using message = 'Invitation expired';
  end if;

  if current_tenant is not null and current_tenant <> member then
    raise sqlstate 'RM006' using message = 'Unit already occupied';
  end if;

  update public.roomory_units set tenant_id = member
    where id = invitation.unit_id and tenant_id is null;
  update public.roomory_invites set used_at = now() where code = invite_code;
  return invitation.unit_id;
end;
$$;
