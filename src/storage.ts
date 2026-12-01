import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { facilities, isCustomFacilityId, makeId, recordTypes, sameFacilityLabel, validateDraft } from './records';
import type { CustomFacility, CustomFacilityId, Draft, Inspection } from './records';

const guestKey = '@roomory/records-v1';
export type Diary = { records: Inspection[]; customFacilities: CustomFacility[] };
const emptyDiary = (): Diary => ({ records: [], customFacilities: [] });
const fileNamePattern = /^[a-z0-9-]+\.(jpg|jpeg|png|webp|heic|heif|gif|avif|bmp)$/i;
const storageKey = (ownerId: string | null) => ownerId === null ? guestKey : guestKey + '/' + ownerId;
const directory = (ownerId: string | null) => ownerId === null
  ? new Directory(Paths.document, 'roomory-photos')
  : new Directory(Paths.document, 'roomory-account-photos', ownerId);

export function photoFile(ownerId: string | null, fileName: string) {
  if (!fileNamePattern.test(fileName)) throw new Error('사진 파일명이 올바르지 않아요.');
  return new File(directory(ownerId), fileName);
}

export function validateInspections(records: unknown): Inspection[] {
  if (!Array.isArray(records) || !records.every((record) =>
    record && (Object.hasOwn(facilities, record.facilityId) || isCustomFacilityId(record.facilityId)) &&
    Object.hasOwn(recordTypes, record.type) &&
    [record.id, record.date, record.createdAt, record.note].every((field) => typeof field === 'string') &&
    [record.updatedAt, record.deletedAt].every((value) => value === undefined ||
      (typeof value === 'string' && Number.isFinite(Date.parse(value)))) &&
    (record.issueId === undefined || typeof record.issueId === 'string') &&
    Array.isArray(record.photoNames) &&
    record.photoNames.every((name: unknown) => typeof name === 'string' && fileNamePattern.test(name)) &&
    Array.isArray(record.unchecked) && record.unchecked.every((part: unknown) => typeof part === 'string')
  )) {
    throw new Error('저장된 기록 형식을 읽을 수 없어요.');
  }
  return records;
}

function validFacilityLabel(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 40 && value === value.trim();
}

export function validateCustomFacilities(value: unknown): CustomFacility[] {
  if (!Array.isArray(value) || !value.every((entry) => entry && isCustomFacilityId(entry.id) &&
    validFacilityLabel(entry.space) && validFacilityLabel(entry.name) &&
    (entry.deleted === undefined || typeof entry.deleted === 'boolean'))) {
    throw new Error('저장된 시설 목록을 읽을 수 없어요.');
  }
  return value;
}

function checkFacilityReferences(diary: Diary) {
  const ids = new Set(diary.customFacilities.map((entry) => entry.id));
  if (diary.records.some((record) => isCustomFacilityId(record.facilityId) && !ids.has(record.facilityId))) {
    throw new Error('기록에 연결된 시설 정보를 찾을 수 없어요.');
  }
  return diary;
}

function parseDiary(saved: unknown): Diary {
  if (saved && typeof saved === 'object' && 'records' in saved) {
    return checkFacilityReferences({ records: validateInspections(saved.records),
      customFacilities: validateCustomFacilities('customFacilities' in saved ? saved.customFacilities : []) });
  }
  return checkFacilityReferences({ records: validateInspections(saved), customFacilities: [] });
}

async function readGuestDiary(): Promise<Diary & { ownerId: string | null }> {
  const value = await AsyncStorage.getItem(guestKey);
  const saved = value === null ? [] : JSON.parse(value);
  return { ...parseDiary(saved), ownerId: typeof saved?.ownerId === 'string' ? saved.ownerId : null };
}

async function readDiary(ownerId: string | null, forWrite = false): Promise<Diary> {
  if (ownerId === null) {
    const { ownerId: reservedFor, ...guest } = await readGuestDiary();
    if (!reservedFor) return guest;
    if (forWrite) throw new Error('기록을 옮기던 계정으로 로그인해 옮기기를 먼저 마쳐 주세요.');
    return emptyDiary();
  }
  const value = await AsyncStorage.getItem(storageKey(ownerId));
  return value === null ? emptyDiary() : parseDiary(JSON.parse(value));
}

let pendingWrite: Promise<unknown> = Promise.resolve();
function writeDiary<T>(operation: () => Promise<T>) {
  const result = pendingWrite.then(operation);
  pendingWrite = result.catch(() => {});
  return result;
}

const activeRecords = (records: Inspection[]) => records.filter((record) => !record.deletedAt);
const visibleDiary = (diary: Diary): Diary => ({ ...diary, records: activeRecords(diary.records) });

function storeDiary(ownerId: string | null, diary: Diary) {
  return AsyncStorage.setItem(storageKey(ownerId), JSON.stringify(diary));
}

export function loadDiaryForBackup(ownerId: string) {
  return writeDiary(() => readDiary(ownerId));
}

export function loadDiary(ownerId: string | null) {
  return writeDiary(async () => visibleDiary(await readDiary(ownerId)));
}

export function addFacility(ownerId: string | null, space: string, name: string) {
  return writeDiary(async () => {
    const diary = await readDiary(ownerId, true);
    space = space.trim();
    name = name.trim();
    if (!validFacilityLabel(space) || !validFacilityLabel(name)) throw new Error('공간과 시설 이름을 각각 1~40자로 입력해 주세요.');
    const activeFacilities = diary.customFacilities.filter((entry) => !entry.deleted);
    if ([...Object.values(facilities), ...activeFacilities].some((entry) => sameFacilityLabel(entry, { space, name }))) {
      throw new Error('이 공간에 같은 이름의 시설이 이미 있어요.');
    }
    const facility: CustomFacility = { id: `custom-${makeId()}`, space, name };
    await storeDiary(ownerId, { ...diary, customFacilities: [...diary.customFacilities, facility] });
    return facility;
  });
}

export function deleteFacility(ownerId: string | null, id: CustomFacilityId) {
  return writeDiary(async () => {
    const diary = await readDiary(ownerId, true);
    const facility = diary.customFacilities.find((entry) => entry.id === id);
    if (!facility || facility.deleted) throw new Error('삭제할 시설을 찾을 수 없어요.');
    if (diary.records.some((record) => record.facilityId === id && !record.deletedAt)) {
      throw new Error('이 시설에 점검 기록이 있어 삭제할 수 없어요.');
    }
    const deleted = { ...facility, deleted: true };
    await storeDiary(ownerId, { ...diary, customFacilities: diary.customFacilities.map((entry) => entry.id === id ? deleted : entry) });
    return deleted;
  });
}

export function saveDiary(ownerId: string | null, draft: Draft): Promise<Inspection> {
  return writeDiary(async () => saveEntry(ownerId, draft, await readDiary(ownerId, true)));
}

function nextVersion(record: Inspection) {
  const previous = Date.parse(record.updatedAt ?? record.createdAt);
  return new Date(Number.isFinite(previous) ? Math.max(Date.now(), previous + 1) : Date.now()).toISOString();
}

function currentEntry(records: Inspection[], original: Inspection) {
  const existing = records.find((record) => record.id === original.id && !record.deletedAt);
  if (!existing || existing.updatedAt !== original.updatedAt) {
    throw new Error('기록이 변경됐어요. 시설 이력에서 다시 열어 주세요.');
  }
  return existing;
}

export function updateDiary(ownerId: string | null, original: Inspection, draft: Draft) {
  return writeDiary(async () => {
    const diary = await readDiary(ownerId, true);
    const existing = currentEntry(diary.records, original);
    return saveEntry(ownerId, {
      ...draft, facilityId: existing.facilityId, type: existing.type, issueId: existing.issueId,
    }, diary, existing);
  });
}

export function deleteDiary(ownerId: string | null, original: Inspection) {
  return writeDiary(async () => {
    const diary = await readDiary(ownerId, true);
    const existing = currentEntry(diary.records, original);
    const version = nextVersion(existing);
    const deleted: Inspection = { ...existing, updatedAt: version, deletedAt: version, note: '', unchecked: [], photoNames: [] };
    const next = diary.records.map((record) => record.id === existing.id ? deleted : record);
    await storeDiary(ownerId, { ...diary, records: next });
    removeUnusedPhotos(ownerId, existing.photoNames, next);
    return activeRecords(next);
  });
}

function removeUnusedPhotos(ownerId: string | null, names: Iterable<string>, records: Inspection[]) {
  const retained = new Set(records.flatMap((record) => record.photoNames));
  for (const name of names) {
    if (retained.has(name)) continue;
    try {
      const file = photoFile(ownerId, name);
      if (file.exists) file.delete();
    } catch {
      // The record change is committed even if an unused file remains.
    }
  }
}

async function saveEntry(ownerId: string | null, draft: Draft, diary: Diary, existing?: Inspection): Promise<Inspection> {
  const { records, customFacilities } = diary;
  if (!existing && !Object.hasOwn(facilities, draft.facilityId) &&
    !customFacilities.some((entry) => entry.id === draft.facilityId && !entry.deleted)) {
    throw new Error('선택한 시설을 찾을 수 없어요.');
  }
  const error = validateDraft(draft, records, !!existing);
  if (error) throw new Error(error);

  const id = existing?.id ?? makeId();
  const photoPrefix = existing ? id + '-' + makeId() : id;
  const { photos, ...fields } = draft;
  const folder = directory(ownerId);
  const copied: File[] = [];
  const entry: Inspection = {
    ...fields,
    id,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    ...(existing ? { updatedAt: nextVersion(existing) } : {}),
    note: fields.note.trim(),
    photoNames: [],
  };

  try {
    if (photos.some((photo) => 'extension' in photo)) folder.create({ idempotent: true, intermediates: true });
    for (const [index, photo] of photos.entries()) {
      if ('savedName' in photo) {
        if (!existing?.photoNames.includes(photo.savedName)) throw new Error('기존 사진을 찾을 수 없어요.');
        entry.photoNames.push(photo.savedName);
        continue;
      }
      const fileName = photoPrefix + '-' + index + '.' + photo.extension;
      const destination = photoFile(ownerId, fileName);
      copied.push(destination);
      await new File(photo.uri).copy(destination);
      entry.photoNames.push(fileName);
    }
    const next = existing ? records.map((record) => record.id === id ? entry : record) : [...records, entry];
    await storeDiary(ownerId, { ...diary, records: next });
    if (existing) removeUnusedPhotos(ownerId, existing.photoNames, next);
    return entry;
  } catch (error) {
    for (const file of copied) {
      try {
        if (file.exists) file.delete();
      } catch {
        // Keep the original failure available to the caller.
      }
    }
    throw error;
  }
}

type FetchPhoto = (name: string, destination: File) => Promise<void>;

function shouldReplace(existing: Inspection, incoming: Inspection) {
  if (existing.deletedAt) return false;
  if (incoming.deletedAt) return true;
  return !!incoming.updatedAt && (!existing.updatedAt || Date.parse(incoming.updatedAt) >= Date.parse(existing.updatedAt));
}

async function mergeRecords(ownerId: string, incoming: Diary, fetchPhoto: FetchPhoto) {
  const { records, customFacilities } = await readDiary(ownerId);
  const byId = new Map(records.map((record) => [record.id, record]));
  const facilitiesById = new Map(customFacilities.map((entry) => [entry.id, entry]));
  let changed = false;
  for (const entry of incoming.customFacilities) {
    const existing = facilitiesById.get(entry.id);
    if (!existing || (entry.deleted && !existing.deleted)) {
      facilitiesById.set(entry.id, existing ? { ...existing, deleted: true } : entry);
      changed = true;
    }
  }
  const photos = new Set<string>();
  const replacedPhotos = new Set<string>();
  for (const record of incoming.records) {
    const existing = byId.get(record.id);
    const replace = !existing || shouldReplace(existing, record);
    if (replace) {
      byId.set(record.id, record);
      changed = true;
      existing?.photoNames.forEach((name) => replacedPhotos.add(name));
    }
    for (const name of record.photoNames) {
      if (!record.deletedAt && (replace || existing.photoNames.includes(name))) photos.add(name);
    }
  }
  const merged = checkFacilityReferences({ records: [...byId.values()], customFacilities: [...facilitiesById.values()] });
  const folder = directory(ownerId);
  if (photos.size) folder.create({ idempotent: true, intermediates: true });
  for (const name of photos) {
    const destination = photoFile(ownerId, name);
    if (destination.exists && destination.size > 0) continue;
    // Write outside the final path so an interrupted transfer can be retried.
    const temporary = new File(folder, name + '.partial');
    if (temporary.exists) temporary.delete();
    try {
      await fetchPhoto(name, temporary);
      if (!temporary.exists || !temporary.size) throw new Error('사진 파일을 불러오지 못했어요. 다시 시도해 주세요.');
      if (destination.exists) destination.delete();
      temporary.move(destination);
    } finally {
      // File.move may update the original File object's URI.
      const leftover = new File(folder, name + '.partial');
      if (leftover.exists) leftover.delete();
    }
  }
  if (changed) {
    await storeDiary(ownerId, merged);
    removeUnusedPhotos(ownerId, replacedPhotos, merged.records);
  }
  return visibleDiary(merged);
}

export function mergeDiary(ownerId: string, diary: Diary, fetchPhoto: FetchPhoto) {
  return writeDiary(() => mergeRecords(ownerId, diary, fetchPhoto));
}

export async function guestDiaryCounts(ownerId: string) {
  const guest = await readGuestDiary();
  if (guest.ownerId !== null && guest.ownerId !== ownerId) return { records: 0, facilities: 0 };
  return { records: activeRecords(guest.records).length, facilities: guest.customFacilities.filter((entry) => !entry.deleted).length };
}

export function moveGuestDiary(ownerId: string) {
  return writeDiary(async () => {
    const guest = await readGuestDiary();
    if (guest.ownerId !== null && guest.ownerId !== ownerId) {
      throw new Error('이 기기 기록은 이미 다른 계정으로 옮기는 중이에요.');
    }
    if (!guest.records.length && !guest.customFacilities.length) return visibleDiary(await readDiary(ownerId));

    const names = new Set(guest.records.flatMap((record) => record.photoNames));
    for (const name of names) {
      const source = photoFile(null, name);
      const destination = photoFile(ownerId, name);
      if (!source.size && !destination.size) {
        throw new Error('기기 기록의 사진을 찾을 수 없어요. 시설 이력에서 사진을 확인해 주세요.');
      }
    }
    if (guest.ownerId === null) {
      // Reserve the source for this account until the account copy is committed.
      await AsyncStorage.setItem(guestKey, JSON.stringify({ ...guest, ownerId }));
    }
    const diary = await mergeRecords(ownerId, guest, async (name, destination) => {
      await photoFile(null, name).copy(destination);
    });
    await AsyncStorage.removeItem(guestKey);
    for (const name of names) {
      try {
        const source = photoFile(null, name);
        if (source.exists) source.delete();
      } catch {
        // The account copy is committed even if an unused device file remains.
      }
    }
    return diary;
  });
}
