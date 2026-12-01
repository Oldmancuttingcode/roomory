import { Directory, File, Paths } from 'expo-file-system';

function directory(ownerId: string | null) {
  return ownerId === null
    ? new Directory(Paths.document, 'roomory-photos')
    : new Directory(Paths.document, 'roomory-account-photos', ownerId);
}

export function localPhoto(ownerId: string | null, name: string) {
  return new File(directory(ownerId), name);
}

export function preparePhotos(ownerId: string | null) {
  directory(ownerId).create({ idempotent: true, intermediates: true });
}

export async function readPhotoSize(file: File) {
  return file.size;
}

export async function removePhoto(file: File) {
  if (file.exists) file.delete();
}

export async function copyPickedPhoto(uri: string, destination: File) {
  await new File(uri).copy(destination);
}

export async function copyLocalPhoto(source: File, destination: File) {
  await source.copy(destination);
}

export async function moveLocalPhoto(source: File, destination: File) {
  if (destination.exists) destination.delete();
  source.move(destination);
}

export async function downloadPhoto(url: string, destination: File) {
  await File.downloadFileAsync(url, destination);
}

export async function pickedPhotoFile(uri: string) {
  return new File(uri);
}

export async function localPhotoPreview(file: File) {
  return { uri: file.uri, dispose: () => {} };
}
