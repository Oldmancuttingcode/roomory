type LocalPhoto = { key: string; arrayBuffer: () => Promise<ArrayBuffer> };

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('roomory-photos', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('photos');
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          database = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      database = undefined;
      throw error;
    });
  }
  return database;
}

async function photoRequest<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('photos', mode);
    const request = operation(transaction.objectStore('photos'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error('사진 저장 작업을 완료하지 못했어요.'));
  });
}

async function readBlob(file: LocalPhoto): Promise<Blob | undefined> {
  return photoRequest('readonly', (store) => store.get(file.key));
}

async function requireBlob(file: LocalPhoto) {
  const blob = await readBlob(file);
  if (!blob) throw new Error('저장된 사진을 찾을 수 없어요.');
  return blob;
}

async function writeBlob(file: LocalPhoto, blob: Blob) {
  await photoRequest('readwrite', (store) => store.put(blob, file.key));
}

async function fetchPhotoBlob(uri: string) {
  const response = await fetch(uri);
  if (!response.ok) throw new Error('선택한 사진을 읽지 못했어요.');
  return response.blob();
}

export function localPhoto(ownerId: string | null, name: string): LocalPhoto {
  const photo: LocalPhoto = {
    key: JSON.stringify([ownerId, name]),
    arrayBuffer: async () => (await requireBlob(photo)).arrayBuffer(),
  };
  return photo;
}

export async function preparePhotos(_ownerId: string | null) {
  await openDatabase();
}

export async function readPhotoSize(file: LocalPhoto) {
  return (await readBlob(file))?.size ?? 0;
}

export async function removePhoto(file: LocalPhoto) {
  await photoRequest('readwrite', (store) => store.delete(file.key));
}

export async function copyPickedPhoto(uri: string, destination: LocalPhoto) {
  await writeBlob(destination, await fetchPhotoBlob(uri));
}

export async function copyLocalPhoto(source: LocalPhoto, destination: LocalPhoto) {
  await writeBlob(destination, await requireBlob(source));
}

export async function moveLocalPhoto(source: LocalPhoto, destination: LocalPhoto) {
  const blob = await requireBlob(source);
  await photoRequest('readwrite', (store) => {
    store.put(blob, destination.key);
    return store.delete(source.key);
  });
}

export const downloadPhoto = copyPickedPhoto;

export async function pickedPhotoFile(uri: string) {
  const blob = await fetchPhotoBlob(uri);
  return { size: blob.size, arrayBuffer: () => blob.arrayBuffer() };
}

export async function localPhotoPreview(file: LocalPhoto) {
  const uri = URL.createObjectURL(await requireBlob(file));
  return { uri, dispose: () => URL.revokeObjectURL(uri) };
}
