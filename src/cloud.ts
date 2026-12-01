import 'react-native-url-polyfill/auto';
import './auth-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, processLock } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { downloadPhoto, readPhotoSize } from './photo-files';
import type { CustomFacility, Inspection } from './records';
import { loadDiaryForBackup, mergeDiary, photoFile, validateCustomFacilities, validateInspections } from './storage';

declare const process: { env: Record<string, string | undefined> };

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const cloud = url?.startsWith('https://') && key?.startsWith('sb_publishable_')
  ? createClient(url, key, {
      auth: {
        storage: AsyncStorage, autoRefreshToken: true, persistSession: true,
        detectSessionInUrl: false, flowType: 'pkce',
        ...(Platform.OS === 'web' ? {} : { lock: processLock }),
      },
    })
  : null;

export type SocialProvider = 'google' | 'kakao';

export async function socialProviderEnabled(provider: SocialProvider) {
  if (!cloud || !url || !key) return false;
  const response = await fetch(new URL('/auth/v1/settings', url), { headers: { apikey: key } });
  if (!response.ok) throw new Error('로그인 설정을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  const settings: { external?: Partial<Record<SocialProvider, boolean>> } = await response.json();
  return settings.external?.[provider] === true;
}

const mimeByExtension: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp',
};
const diaryTable = 'roomory_inspections';
const facilityTable = 'roomory_facilities';
const diaryBucket = 'roomory-inspection-photos';

async function diaryClient(ownerId: string) {
  if (!cloud) throw new Error('Supabase 연결 설정을 확인해 주세요.');
  const { data, error } = await cloud.auth.getUser();
  if (error || data.user?.id !== ownerId) throw new Error('룸모리 계정으로 다시 로그인해 주세요.');
  return cloud;
}

export async function uploadDiary(ownerId: string) {
  const db = await diaryClient(ownerId);
  const { records, customFacilities } = await loadDiaryForBackup(ownerId);
  const deletedFacilityIds = customFacilities.filter((facility) => facility.deleted).map((facility) => facility.id);
  const facilityCount = customFacilities.length - deletedFacilityIds.length;
  const facilityCounts = { facilityCount, deletedFacilityCount: deletedFacilityIds.length };

  const requestedPhotos = [...new Set(records.flatMap((record) => record.photoNames))];
  const photos = await Promise.all(requestedPhotos.map(async (name) => {
    const file = photoFile(ownerId, name);
    if (!await readPhotoSize(file)) throw new Error('기기에서 열 수 없는 사진이 있어요. 시설 이력에서 사진을 확인해 주세요.');
    return { name, file };
  }));
  if (customFacilities.length) {
    const { error } = await db.from(facilityTable).upsert(
      customFacilities.map(({ id, space, name, deleted }) => ({ id, space, name, is_deleted: !!deleted, owner_id: ownerId })),
      { onConflict: 'owner_id,id', ignoreDuplicates: true },
    );
    if (error) throw new Error('시설 목록을 백업하지 못했어요. SQL 적용 여부와 연결 상태를 확인해 주세요.');
  }
  for (let start = 0; start < deletedFacilityIds.length; start += 100) {
    const { error } = await db.from(facilityTable).update({ is_deleted: true })
      .eq('owner_id', ownerId).eq('is_deleted', false).in('id', deletedFacilityIds.slice(start, start + 100));
    if (error) throw new Error('시설 삭제를 백업에 반영하지 못했어요. 다시 시도해 주세요.');
  }
  if (!records.length) return { ...facilityCounts, recordCount: 0, photoCount: 0, deletedCount: 0, skippedCount: 0 };

  const bucket = db.storage.from(diaryBucket);

  for (const { name, file } of photos) {
    const extension = name.split('.').pop()?.toLowerCase() ?? '';
    const { error: uploadError } = await bucket.upload(ownerId + '/' + name, await file.arrayBuffer(), {
      contentType: mimeByExtension[extension] ?? 'application/octet-stream',
      upsert: true,
    });
    if (uploadError) throw new Error('사진을 올리지 못했어요. Storage 권한이나 파일 크기를 확인하고 다시 시도해 주세요.');
  }

  const rows = records.map((record) => ({
    owner_id: ownerId,
    id: record.id,
    facility_id: record.facilityId,
    record_type: record.type,
    inspected_on: record.date,
    created_at: record.createdAt,
    updated_at: record.updatedAt ?? null,
    deleted_at: record.deletedAt ?? null,
    note: record.note,
    unchecked_parts: record.unchecked,
    photo_names: record.photoNames,
    issue_id: record.issueId ?? null,
  }));
  const { data: written, error: writeError } = await db.from(diaryTable).upsert(rows, {
    onConflict: 'owner_id,id',
  }).select('id,deleted_at');
  if (writeError || !written) throw new Error('DB에 기록을 등록하지 못했어요. SQL 적용 여부를 확인하고 다시 시도해 주세요.');
  const deletedCount = written.filter((record) => record.deleted_at).length;
  return { ...facilityCounts, recordCount: written.length - deletedCount, photoCount: photos.length,
    deletedCount, skippedCount: rows.length - written.length };
}

export async function restoreDiary(ownerId: string) {
  const db = await diaryClient(ownerId);
  const backup: Inspection[] = [];
  let cursor: string | undefined;
  while (true) {
    const query = db.from(diaryTable).select(
      'id,facility_id,record_type,inspected_on,created_at,updated_at,deleted_at,note,unchecked_parts,photo_names,issue_id',
    ).eq('owner_id', ownerId).order('id').limit(100);
    const { data, error } = await (cursor === undefined ? query : query.gt('id', cursor));
    if (error) throw new Error('서버에서 기록을 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
    if (!data?.length) break;
    backup.push(...validateInspections(data.map((row) => ({
      id: row.id,
      facilityId: row.facility_id,
      type: row.record_type,
      date: row.inspected_on,
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? undefined,
      deletedAt: row.deleted_at ?? undefined,
      note: row.note,
      unchecked: row.unchecked_parts,
      photoNames: row.photo_names,
      issueId: row.issue_id ?? undefined,
    }))));
    cursor = backup[backup.length - 1].id;
  }
  // Read the catalog after the records because uploads write the catalog first.
  const customFacilities: CustomFacility[] = [];
  cursor = undefined;
  while (true) {
    const query = db.from(facilityTable).select('id,space,name,is_deleted').eq('owner_id', ownerId).order('id').limit(100);
    const { data, error } = await (cursor === undefined ? query : query.gt('id', cursor));
    if (error) throw new Error('서버에서 시설 목록을 불러오지 못했어요. SQL 적용 여부와 연결 상태를 확인해 주세요.');
    if (!data?.length) break;
    customFacilities.push(...validateCustomFacilities(data.map(({ id, space, name, is_deleted }) => ({
      id, space, name, deleted: is_deleted,
    }))));
    cursor = customFacilities[customFacilities.length - 1].id;
  }
  const bucket = db.storage.from(diaryBucket);
  const diary = await mergeDiary(ownerId, { records: backup, customFacilities }, async (name, destination) => {
    const { data, error } = await bucket.createSignedUrl(ownerId + '/' + name, 120);
    if (error || !data) throw new Error('서버에서 사진을 찾을 수 없어요. 연결과 백업 기록을 확인해 주세요.');
    try {
      await downloadPhoto(data.signedUrl, destination);
    } catch {
      throw new Error('사진을 내려받지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
    }
  });
  const deletedFacilityCount = customFacilities.filter((entry) => entry.deleted).length;
  return { diary, backupCount: backup.filter((record) => !record.deletedAt).length,
    facilityCount: customFacilities.length - deletedFacilityCount, deletedFacilityCount };
}
