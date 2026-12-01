import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { facilities, makeId, recordTypes, validateDraft } from './records';
import type { Draft, Inspection } from './records';

const guestKey = '@roomory/records-v1';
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
    record && Object.hasOwn(facilities, record.facilityId) &&
    Object.hasOwn(recordTypes, record.type) &&
    [record.id, record.date, record.createdAt, record.note].every((field) => typeof field === 'string') &&
    (record.issueId === undefined || typeof record.issueId === 'string') &&
    Array.isArray(record.photoNames) &&
    record.photoNames.every((name: unknown) => typeof name === 'string' && fileNamePattern.test(name)) &&
    Array.isArray(record.unchecked) && record.unchecked.every((part: unknown) => typeof part === 'string')
  )) {
    throw new Error('저장된 기록 형식을 읽을 수 없어요.');
  }
  return records;
}

async function readGuestDiary(): Promise<{ ownerId: string | null; records: Inspection[] }> {
  const value = await AsyncStorage.getItem(guestKey);
  const saved = value === null ? [] : JSON.parse(value);
  if (saved && typeof saved.ownerId === 'string') {
    return { ownerId: saved.ownerId, records: validateInspections(saved.records) };
  }
  return { ownerId: null, records: validateInspections(saved) };
}

async function readDiary(ownerId: string | null): Promise<Inspection[]> {
  if (ownerId === null) {
    const guest = await readGuestDiary();
    return guest.ownerId === null ? guest.records : [];
  }
  const value = await AsyncStorage.getItem(storageKey(ownerId));
  return value === null ? [] : validateInspections(JSON.parse(value));
}

let pendingWrite: Promise<unknown> = Promise.resolve();
function writeDiary<T>(operation: () => Promise<T>) {
  const result = pendingWrite.then(operation);
  pendingWrite = result.catch(() => {});
  return result;
}

export function loadDiary(ownerId: string | null) {
  return writeDiary(() => readDiary(ownerId));
}

export function saveDiary(ownerId: string | null, draft: Draft): Promise<Inspection> {
  return writeDiary(async () => {
    if (ownerId === null) {
      const guest = await readGuestDiary();
      if (guest.ownerId !== null) {
        throw new Error('기록을 옮기던 계정으로 로그인해 옮기기를 먼저 마쳐 주세요.');
      }
      return saveEntry(ownerId, draft, guest.records);
    }
    return saveEntry(ownerId, draft, await readDiary(ownerId));
  });
}

async function saveEntry(ownerId: string | null, draft: Draft, records: Inspection[]): Promise<Inspection> {
  const error = validateDraft(draft, records);
  if (error) throw new Error(error);

  const id = makeId();
  const { photos, ...fields } = draft;
  const folder = directory(ownerId);
  const copied: File[] = [];
  const entry: Inspection = {
    ...fields,
    id,
    createdAt: new Date().toISOString(),
    note: fields.note.trim(),
    photoNames: [],
  };

  try {
    if (photos.length) folder.create({ idempotent: true, intermediates: true });
    for (const [index, photo] of photos.entries()) {
      const fileName = id + '-' + index + '.' + photo.extension;
      const destination = photoFile(ownerId, fileName);
      copied.push(destination);
      await new File(photo.uri).copy(destination);
      entry.photoNames.push(fileName);
    }
    await AsyncStorage.setItem(storageKey(ownerId), JSON.stringify([...records, entry]));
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

async function mergeRecords(ownerId: string, incoming: Inspection[], fetchPhoto: FetchPhoto) {
  const records = await readDiary(ownerId);
  const byId = new Map(records.map((record) => [record.id, record]));
  const photos = new Set<string>();
  for (const record of incoming) {
    const existing = byId.get(record.id);
    if (!existing) byId.set(record.id, record);
    for (const name of record.photoNames) {
      if (!existing || existing.photoNames.includes(name)) photos.add(name);
    }
  }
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
  const merged = [...byId.values()];
  if (merged.length !== records.length) await AsyncStorage.setItem(storageKey(ownerId), JSON.stringify(merged));
  return merged;
}

export function mergeDiary(ownerId: string, records: Inspection[], fetchPhoto: FetchPhoto) {
  return writeDiary(() => mergeRecords(ownerId, records, fetchPhoto));
}

export async function guestDiaryCount(ownerId: string) {
  const guest = await readGuestDiary();
  return guest.ownerId === null || guest.ownerId === ownerId ? guest.records.length : 0;
}

export function moveGuestDiary(ownerId: string) {
  return writeDiary(async () => {
    const guest = await readGuestDiary();
    if (guest.ownerId !== null && guest.ownerId !== ownerId) {
      throw new Error('이 기기 기록은 이미 다른 계정으로 옮기는 중이에요.');
    }
    if (!guest.records.length) return readDiary(ownerId);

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
      await AsyncStorage.setItem(guestKey, JSON.stringify({ ownerId, records: guest.records }));
    }
    const records = await mergeRecords(ownerId, guest.records, async (name, destination) => {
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
    return records;
  });
}
