import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { facilities, makeId, recordTypes, validateDraft } from './records';
import type { Draft, Inspection } from './records';

const storageKey = '@roomory/records-v1';
const fileNamePattern = /^[a-z0-9-]+\.(jpg|jpeg|png|webp|heic|heif|gif|avif|bmp)$/i;
const directory = () => new Directory(Paths.document, 'roomory-photos');

export function photoUri(fileName: string) {
  if (!fileNamePattern.test(fileName)) throw new Error('사진 파일명이 올바르지 않아요.');
  return new File(directory(), fileName).uri;
}

export async function loadDiary(): Promise<Inspection[]> {
  const value = await AsyncStorage.getItem(storageKey);
  if (value === null) return [];
  const records = JSON.parse(value);
  if (!Array.isArray(records) || !records.every((record) =>
    record && Object.hasOwn(facilities, record.facilityId) &&
    Object.hasOwn(recordTypes, record.type) &&
    [record.id, record.date, record.createdAt, record.note].every((field) => typeof field === 'string') &&
    Array.isArray(record.photoNames) &&
    record.photoNames.every((name: unknown) => typeof name === 'string' && fileNamePattern.test(name)) &&
    Array.isArray(record.unchecked) && record.unchecked.every((part: unknown) => typeof part === 'string')
  )) {
    throw new Error('저장된 기록 형식을 읽을 수 없어요.');
  }
  return records;
}

export async function saveDiary(draft: Draft, records: Inspection[]): Promise<Inspection> {
  const error = validateDraft(draft, records);
  if (error) throw new Error(error);

  const id = makeId();
  const { photos, ...fields } = draft;
  const folder = directory();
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
      if (!fileNamePattern.test(fileName)) throw new Error('사진 형식을 확인해 주세요.');
      const destination = new File(folder, fileName);
      copied.push(destination);
      await new File(photo.uri).copy(destination);
      entry.photoNames.push(fileName);
    }
    await AsyncStorage.setItem(storageKey, JSON.stringify([...records, entry]));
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
