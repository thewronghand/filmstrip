import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { SEED_CAMERAS, type Camera, type Film, type PresetData, type StoredLogo } from '@/lib/models';

interface FilmstripDB extends DBSchema {
  cameras: { key: string; value: Camera };
  films: { key: string; value: Film };
  logos: { key: string; value: StoredLogo };
}

type StoreNames = ['cameras', 'films', 'logos'];
type PresetTransaction = IDBPTransaction<FilmstripDB, StoreNames, 'readwrite'>;
let database: Promise<IDBPDatabase<FilmstripDB>> | undefined;
export function getDatabase(): Promise<IDBPDatabase<FilmstripDB>> {
  if (!database) {
    database = openDB<FilmstripDB>('filmstrip', 1, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        if (oldVersion < 1) {
          db.createObjectStore('cameras', { keyPath: 'id' });
          db.createObjectStore('films', { keyPath: 'id' });
          db.createObjectStore('logos', { keyPath: 'id' });
          for (const camera of SEED_CAMERAS) void transaction.objectStore('cameras').put(camera);
        }
      },
    }).catch((error: unknown) => { database = undefined; throw error; });
  }
  return database;
}

export async function readPresets(): Promise<PresetData> {
  const db = await getDatabase();
  const [cameras, films, logos] = await Promise.all([db.getAll('cameras'), db.getAll('films'), db.getAll('logos')]);
  return { cameras, films, logos };
}

async function removeUnreferencedLogos(transaction: PresetTransaction): Promise<void> {
  const [cameras, films, keys] = await Promise.all([
    transaction.objectStore('cameras').getAll(), transaction.objectStore('films').getAll(), transaction.objectStore('logos').getAllKeys(),
  ]);
  const referenced = new Set([...cameras, ...films].flatMap((preset) => preset.logoId ? [preset.logoId] : []));
  await Promise.all(keys.filter((key) => !referenced.has(key)).map((key) => transaction.objectStore('logos').delete(key)));
}

export async function savePreset(store: 'cameras', value: Camera, logo?: StoredLogo): Promise<void>;
export async function savePreset(store: 'films', value: Film, logo?: StoredLogo): Promise<void>;
export async function savePreset(store: 'cameras' | 'films', value: Camera | Film, logo?: StoredLogo): Promise<void> {
  const tx = (await getDatabase()).transaction(['cameras', 'films', 'logos'], 'readwrite');
  if (logo) await tx.objectStore('logos').put(logo);
  if (value.logoId && !await tx.objectStore('logos').get(value.logoId)) {
    tx.abort();
    await tx.done.catch(() => undefined);
    throw new Error('선택한 로고를 찾을 수 없습니다.');
  }
  if (store === 'cameras' && 'model' in value) await tx.objectStore('cameras').put(value);
  else if (store === 'films' && 'iso' in value) await tx.objectStore('films').put(value);
  else { tx.abort(); await tx.done.catch(() => undefined); throw new Error('프리셋 종류가 올바르지 않습니다.'); }
  await removeUnreferencedLogos(tx);
  await tx.done;
}

export async function deletePreset(store: 'cameras' | 'films', id: string): Promise<void> {
  const tx = (await getDatabase()).transaction(['cameras', 'films', 'logos'], 'readwrite');
  await tx.objectStore(store).delete(id);
  await removeUnreferencedLogos(tx);
  await tx.done;
}

export async function replacePresets(data: PresetData): Promise<void> {
  const db = await getDatabase();
  const transaction = db.transaction(['cameras', 'films', 'logos'], 'readwrite');
  await Promise.all([
    transaction.objectStore('cameras').clear(), transaction.objectStore('films').clear(), transaction.objectStore('logos').clear(),
  ]);
  for (const camera of data.cameras) await transaction.objectStore('cameras').put(camera);
  for (const film of data.films) await transaction.objectStore('films').put(film);
  for (const logo of data.logos) await transaction.objectStore('logos').put(logo);
  await removeUnreferencedLogos(transaction);
  await transaction.done;
}
