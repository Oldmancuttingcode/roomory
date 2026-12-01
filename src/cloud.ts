import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, processLock } from '@supabase/supabase-js';
import { File } from 'expo-file-system';
import type { Inspection } from './records';
import { mergeDiary, photoFile, validateInspections } from './storage';

declare const process: { env: Record<string, string | undefined> };

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const cloud = url?.startsWith('https://') && key?.startsWith('sb_publishable_')
  ? createClient(url, key, {
      auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, lock: processLock },
    })
  : null;

const mimeByExtension: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp',
};
const diaryTable = 'roomory_inspections';
const diaryBucket = 'roomory-inspection-photos';

async function diaryClient(ownerId: string) {
  if (!cloud) throw new Error('Supabase 연결 설정을 확인해 주세요.');
  const { data, error } = await cloud.auth.getUser();
  if (error || data.user?.id !== ownerId) throw new Error('룸모리 계정으로 다시 로그인해 주세요.');
  return cloud;
}

export async function uploadDiary(ownerId: string, records: Inspection[]) {
  const db = await diaryClient(ownerId);
  if (!records.length) return { recordCount: 0, photoCount: 0 };

  const requestedPhotos = [...new Set(records.flatMap((record) => record.photoNames))];
  const photos = requestedPhotos.map((name) => {
    const file = photoFile(ownerId, name);
    if (!file.size) throw new Error('기기에서 열 수 없는 사진이 있어요. 시설 이력에서 사진을 확인해 주세요.');
    return { name, file };
  });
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
    note: record.note,
    unchecked_parts: record.unchecked,
    photo_names: record.photoNames,
    issue_id: record.issueId ?? null,
  }));
  const { error: writeError } = await db.from(diaryTable).upsert(rows, {
    onConflict: 'owner_id,id',
  });
  if (writeError) throw new Error('DB에 기록을 등록하지 못했어요. SQL 적용 여부를 확인하고 다시 시도해 주세요.');
  return { recordCount: rows.length, photoCount: photos.length };
}

export async function restoreDiary(ownerId: string) {
  const db = await diaryClient(ownerId);
  const backup: Inspection[] = [];
  let cursor: string | undefined;
  while (true) {
    const query = db.from(diaryTable).select(
      'id,facility_id,record_type,inspected_on,created_at,note,unchecked_parts,photo_names,issue_id',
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
      note: row.note,
      unchecked: row.unchecked_parts,
      photoNames: row.photo_names,
      issueId: row.issue_id ?? undefined,
    }))));
    cursor = backup[backup.length - 1].id;
  }
  const bucket = db.storage.from(diaryBucket);
  const records = await mergeDiary(ownerId, backup, async (name, destination) => {
    const { data, error } = await bucket.createSignedUrl(ownerId + '/' + name, 120);
    if (error || !data) throw new Error('서버에서 사진을 찾을 수 없어요. 연결과 백업 기록을 확인해 주세요.');
    try {
      await File.downloadFileAsync(data.signedUrl, destination);
    } catch {
      throw new Error('사진을 내려받지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
    }
  });
  return { records, backupCount: backup.length };
}
