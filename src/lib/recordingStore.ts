const DB_NAME = 'facestudio_ai_private_db';
const DB_VERSION = 1;
const STORE_RECORDINGS = 'recordings';
const STORE_LOCAL_FACES = 'local_faces';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_RECORDINGS)) {
        db.createObjectStore(STORE_RECORDINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LOCAL_FACES)) {
        db.createObjectStore(STORE_LOCAL_FACES, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export interface StoredRecordingRecord {
  id: string;
  ownerId: string;
  title: string;
  durationMs: number;
  resolution: '480p' | '720p' | '1080p';
  mimeType: string;
  sizeBytes: number;
  faceReferenceName: string;
  createdAtMs: number;
  blob: Blob;
}

export async function saveRecordingBlob(record: StoredRecordingRecord): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
    tx.objectStore(STORE_RECORDINGS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getRecordingBlob(id: string): Promise<StoredRecordingRecord | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readonly');
    const req = tx.objectStore(STORE_RECORDINGS).get(id);
    req.onsuccess = () => resolve(req.result as StoredRecordingRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function listLocalRecordings(ownerId: string): Promise<StoredRecordingRecord[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readonly');
    const req = tx.objectStore(STORE_RECORDINGS).getAll();
    req.onsuccess = () => {
      const all = (req.result as StoredRecordingRecord[]) || [];
      resolve(
        all
          .filter((item) => item.ownerId === ownerId)
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
      );
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteRecordingBlob(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
    tx.objectStore(STORE_RECORDINGS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllLocalSessionData(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_RECORDINGS, STORE_LOCAL_FACES], 'readwrite');
    tx.objectStore(STORE_RECORDINGS).clear();
    tx.objectStore(STORE_LOCAL_FACES).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
