import { cloud } from './cloud';
import { pickedPhotoFile, readPhotoSize } from './photo-files';
import { photoFile } from './storage';
import type { FacilityId } from './records';
import type { User } from '@supabase/supabase-js';

export const accountRoleLabels = { owner: '임대인', tenant: '임차인' } as const;
export type AccountRole = keyof typeof accountRoleLabels;
export const unitStatuses = { normal: '정상', attention: '확인 필요', maintenance: '관리 중' } as const;
export const repairStatuses = { received: '접수', in_progress: '처리 중', done: '조치 완료', confirmed: '임차인 확인' } as const;
export type UnitStatus = keyof typeof unitStatuses;
export type RepairStatus = keyof typeof repairStatuses;
export type Building = { id: string; owner_id: string; name: string };
export type Unit = { id: string; building_id: string; label: string; tenant_id: string | null };
export type UnitManagement = { unit_id: string; status: UnitStatus; note: string; updated_at: string };
export type Notice = { id: string; building_id: string; title: string; body: string; created_at: string };
export type Repair = {
  id: string; unit_id: string; tenant_id: string; facility_id: FacilityId; facility_label: string | null; description: string;
  photos: string[]; status: RepairStatus; visit_at: string | null; action_note: string; created_at: string;
};

const repairColumns = 'id,unit_id,tenant_id,facility_id,facility_label,description,photos,status,visit_at,action_note,created_at';

function client() {
  if (!cloud) throw new Error('Supabase 연결을 확인해 주세요.');
  return cloud;
}

function check(error: { message: string; code?: string } | null, message: string): void {
  if (!error) return;
  if (error.code === '23505') throw new Error('이미 등록된 항목이에요.');
  throw new Error(message);
}

// This preference only selects the management screen. Database policies use ownership and tenancy.
export function getAccountRole(user: User | null): AccountRole | undefined {
  const role = user?.user_metadata?.roomory_role;
  return role === 'owner' || role === 'tenant' ? role : undefined;
}

export async function saveAccountRole(userId: string, role: AccountRole) {
  const db = client();
  const { data: current, error: readError } = await db.auth.getUser();
  if (readError || current.user?.id !== userId) throw new Error('룸모리 계정으로 다시 로그인해 주세요.');
  if (getAccountRole(current.user)) return;
  const { error } = await db.auth.updateUser({ data: { roomory_role: role } });
  check(error, '계정 유형을 저장하지 못했어요. 다시 시도해 주세요.');
}

export async function loadManagement(repairId?: string) {
  const db = client();
  const [me, buildings, units, management, notices, repairs, target] = await Promise.all([
    db.auth.getUser(),
    db.from('roomory_buildings').select('id,owner_id,name').order('name'),
    db.from('roomory_units').select('id,building_id,label,tenant_id').order('label'),
    db.from('roomory_unit_management').select('unit_id,status,note,updated_at'),
    db.from('roomory_notices').select('id,building_id,title,body,created_at').order('created_at', { ascending: false }),
    db.from('roomory_repairs').select(repairColumns).order('created_at', { ascending: false }),
    repairId ? db.from('roomory_repairs').select(repairColumns).eq('id', repairId).maybeSingle() : { data: null, error: null },
  ]);
  if (me.error || !me.data.user) throw new Error('룸모리 계정으로 다시 로그인해 주세요.');
  check(buildings.error ?? units.error ?? management.error ?? notices.error ?? repairs.error ?? target.error,
    '공동 관리 정보를 불러오지 못했어요. 연결을 확인하고 새로고침해 주세요.');
  const visibleRepairs = (repairs.data ?? []) as Repair[];
  if (target.data && !visibleRepairs.some((repair) => repair.id === target.data?.id)) visibleRepairs.push(target.data as Repair);
  return {
    userId: me.data.user.id,
    accountRole: getAccountRole(me.data.user),
    buildings: (buildings.data ?? []) as Building[], units: (units.data ?? []) as Unit[],
    management: (management.data ?? []) as UnitManagement[], notices: (notices.data ?? []) as Notice[],
    repairs: visibleRepairs,
  };
}

export type ManagementData = Awaited<ReturnType<typeof loadManagement>>;

export async function loadOwnerHistoryDirectory(ownerId: string) {
  const { data, error } = await client().from('roomory_buildings')
    .select('id,name,units:roomory_units(id,building_id,label,tenant_id)')
    .eq('owner_id', ownerId).order('name').order('id');
  check(error, '건물과 호실 목록을 불러오지 못했어요.');
  return (data ?? []).map((building) => ({
    ...building,
    units: building.units.sort((first, second) => first.label.localeCompare(second.label, 'ko-KR', { numeric: true })),
  }));
}

export type OwnerHistoryDirectory = Awaited<ReturnType<typeof loadOwnerHistoryDirectory>>;
export type RepairHistoryCursor = Pick<Repair, 'created_at' | 'id'>;
export type OwnerPendingRepair = Pick<Repair, 'id' | 'unit_id' | 'facility_id' | 'facility_label' | 'description' | 'status'> & {
  unit: { label: string; building: { id: string; name: string } };
};

export async function loadOwnerPendingRepairs(ownerId: string) {
  const { data, error } = await client().from('roomory_repairs')
    .select('id,unit_id,facility_id,facility_label,description,status,unit:roomory_units!inner(label,building:roomory_buildings!inner(id,name))')
    .eq('unit.building.owner_id', ownerId).in('status', ['received', 'in_progress'])
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5);
  check(error, '수리 요청을 불러오지 못했어요.');
  return (data ?? []) as unknown as OwnerPendingRepair[];
}

export async function loadUnitRepairHistory(unitId: string, after?: RepairHistoryCursor) {
  const pageSize = 20;
  let query = client().from('roomory_repairs').select(repairColumns).eq('unit_id', unitId)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(pageSize + 1);
  if (after) {
    query = query.or(`created_at.lt.${after.created_at},and(created_at.eq.${after.created_at},id.lt.${after.id})`);
  }
  const { data, error } = await query;
  check(error, '호실의 수리 이력을 불러오지 못했어요.');
  const repairs = (data ?? []).slice(0, pageSize) as Repair[];
  const last = repairs[repairs.length - 1];
  const next = data && data.length > pageSize ? { created_at: last.created_at, id: last.id } : undefined;
  return { repairs, next };
}

export function previousManagementRoles(data: ManagementData): AccountRole[] {
  const roles: AccountRole[] = [];
  if (data.units.some((unit) => unit.tenant_id === data.userId) ||
    data.repairs.some((repair) => repair.tenant_id === data.userId)) roles.push('tenant');
  if (data.buildings.some((building) => building.owner_id === data.userId)) roles.push('owner');
  return roles;
}

export async function addBuilding(name: string) {
  const { data, error } = await client().from('roomory_buildings').insert({ name }).select('id').single();
  check(error, '건물을 등록하지 못했어요.');
  if (typeof data?.id !== 'string') throw new Error('등록한 건물을 확인하지 못했어요.');
  return data.id;
}

export async function addUnit(buildingId: string, label: string) {
  const { error } = await client().from('roomory_units').insert({ building_id: buildingId, label });
  check(error, '호실을 등록하지 못했어요.');
}

export async function createInvite(unitId: string) {
  const { data, error } = await client().from('roomory_invites').insert({ unit_id: unitId }).select('code').single();
  if (error?.code === 'RM006') throw new Error('이미 임차인이 연결된 호실이에요. 새로고침해 주세요.');
  check(error, '초대 코드를 만들지 못했어요.');
  if (!data) throw new Error('초대 코드가 반환되지 않았어요.');
  return data.code as string;
}

const inviteErrors: Record<string, string> = {
  RM001: '룸모리 계정으로 다시 로그인해 주세요.',
  RM002: '등록되지 않은 초대 코드예요. 임대인에게 코드를 확인해 주세요.',
  RM003: '본인 소유 호실이에요. 로그아웃한 뒤 다른 임차인 계정으로 로그인해 주세요.',
  RM004: '이미 사용된 초대 코드예요.',
  RM005: '만료된 초대 코드예요. 임대인에게 새 코드를 요청해 주세요.',
  RM006: '다른 임차인이 이미 이 호실에 연결되어 있어요.',
};

export async function acceptInvite(input: string): Promise<string> {
  const codes = input.match(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi);
  if (!codes?.length) throw new Error('초대 코드가 없거나 형식이 올바르지 않아요.');
  if (codes.length > 1) throw new Error('초대 코드를 한 개만 입력해 주세요.');

  const { data, error } = await client().rpc('roomory_accept_invite', { invite_code: codes[0] });
  if (error || typeof data !== 'string') {
    throw new Error((error && inviteErrors[error.code]) || '호실에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  return data;
}

export async function endTenancy(unitId: string, tenantId: string) {
  const { error } = await client().rpc('roomory_end_tenancy', { target: unitId, expected_tenant: tenantId });
  if (error?.code === 'RM007') throw new Error('연결된 임차인이 바뀌었어요. 새로고침하고 다시 확인해 주세요.');
  check(error, '퇴실을 처리하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.');
}

export async function saveUnit(unitId: string, status: UnitStatus, note: string) {
  const { error } = await client().from('roomory_unit_management').upsert({
    unit_id: unitId, status, note, updated_at: new Date().toISOString(),
  }, { onConflict: 'unit_id' });
  check(error, '호실 관리 정보를 저장하지 못했어요.');
}

export async function publishNotice(buildingId: string, title: string, body: string) {
  const { error } = await client().from('roomory_notices').insert({ building_id: buildingId, title, body });
  check(error, '공지를 게시하지 못했어요.');
}

const mimeTypes: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic',
  heif: 'image/heif', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp',
};
const bucketName = 'roomory-repair-photos';

export function requestId() {
  // Uniqueness for retries only. Authorization is enforced by Supabase.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (kind) => {
    const n = Math.floor(Math.random() * 16);
    return (kind === 'x' ? n : (n & 3) | 8).toString(16);
  });
}

export async function sendRepair(input: {
  id: string; unit: Unit; facilityId: FacilityId; facilityLabel?: string; description: string; photoNames: string[];
  pickedPhotos?: { uri: string; extension: string }[];
}) {
  const db = client();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user || input.unit.tenant_id !== data.user.id) throw new Error('연결된 임차인 계정으로 다시 로그인해 주세요.');
  const ownerId = data.user.id;
  const pickedPhotos = input.pickedPhotos ?? [];
  if (input.photoNames.length + pickedPhotos.length > 12) throw new Error('사진은 최대 12장까지 첨부할 수 있어요.');
  const candidates = [
    ...input.photoNames.map((name) => ({
      name, extension: name.split('.').pop()?.toLowerCase() ?? '',
      open: async () => {
        const file = photoFile(ownerId, name);
        return { size: await readPhotoSize(file), arrayBuffer: () => file.arrayBuffer() };
      },
    })),
    ...pickedPhotos.map(({ uri, extension }) => ({
      name: 'attachment.' + extension, extension, open: () => pickedPhotoFile(uri),
    })),
  ];
  const files = [];
  for (const { name, extension, open } of candidates) {
    const file = await open().catch(() => null);
    if (!file?.size) throw new Error('선택한 사진을 기기에서 찾을 수 없어요. 사진을 다시 선택해 주세요.');
    if (!Object.hasOwn(mimeTypes, extension) || file.size > 20 * 1024 * 1024) {
      throw new Error('선택한 사진의 파일 형식과 크기(20MB 이하)를 확인해 주세요.');
    }
    files.push({ file, name, mime: mimeTypes[extension] });
  }
  const bucket = db.storage.from(bucketName);
  const photos: string[] = [];
  for (const [index, { file, name, mime }] of files.entries()) {
    const path = [ownerId, input.id, index + '-' + name].join('/');
    const bytes = await file.arrayBuffer().catch(() => {
      throw new Error('선택한 사진을 읽지 못했어요. 사진을 확인하고 다시 전송해 주세요.');
    });
    const uploaded = await bucket.upload(path, bytes, { contentType: mime });
    if (uploaded.error) {
      const existing = await bucket.exists(path);
      if (existing.error || !existing.data) throw new Error('사진을 올리지 못했어요. 다시 전송해 주세요.');
    }
    photos.push(path);
  }
  const facilityLabel = input.facilityLabel ?? null;
  const { error: insertError } = await db.from('roomory_repairs').insert({
    id: input.id, unit_id: input.unit.id, facility_id: input.facilityId, facility_label: facilityLabel, description: input.description, photos,
  });
  if (insertError) {
    const { data: existing } = await db.from('roomory_repairs')
      .select('tenant_id,unit_id,facility_id,facility_label,description,photos').eq('id', input.id).maybeSingle();
    if (existing?.tenant_id === data.user.id && existing.unit_id === input.unit.id
      && existing.facility_id === input.facilityId && existing.facility_label === facilityLabel && existing.description === input.description
      && existing.photos.length === photos.length && photos.every((path, index) => path === existing.photos[index])) return;
  }
  if (insertError?.code === 'RM008') throw new Error('이 호실 연결이 종료됐어요. 새로고침해 주세요.');
  check(insertError, '수리 요청을 보내지 못했어요. 다시 전송해 주세요.');
}

export async function viewRepairPhoto(path: string) {
  const { data, error } = await client().storage.from(bucketName).createSignedUrl(path, 120);
  check(error, '공유 사진을 열지 못했어요.');
  if (!data) throw new Error('공유 사진을 열지 못했어요.');
  return data.signedUrl;
}

export async function changeRepair(id: string, status: RepairStatus, visitAt: string | null = null, note = '') {
  const { error } = await client().rpc('roomory_change_repair', {
    target: id, next_status: status, planned_visit: visitAt, note,
  });
  if (error?.code === 'RM008') throw new Error('이 호실 연결이 종료됐어요. 새로고침해 주세요.');
  check(error, '수리 상태를 변경하지 못했어요. 최신 상태를 확인해 주세요.');
}
