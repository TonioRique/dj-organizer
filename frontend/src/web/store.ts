/** A tiny key-value store in IndexedDB: the only place a folder handle can be kept. */

const NAME = "dj-organizer";
const STORE = "kv";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB"));
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = act(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB"));
    });
  } finally {
    db.close();
  }
}

export const getItem = <T>(key: string) =>
  run<T | undefined>("readonly", (store) => store.get(key));
export const setItem = (key: string, value: unknown) =>
  run<IDBValidKey>("readwrite", (store) => store.put(value, key));
