/**
 * 這台裝置上的資料庫（IndexedDB）：筆記的副本、還沒送出去的改動與照片。
 * 瀏覽器不給用（例如某些無痕模式）時全部變成空操作，程式照常運作，只是關掉就沒了。
 */
const NAME = "notes";
export type StoreName = "entries" | "outbox" | "photos" | "meta";

const open = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    try {
      const req = indexedDB.open(NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore("entries", { keyPath: "id" });
        db.createObjectStore("outbox", { keyPath: "id" });
        db.createObjectStore("photos", { keyPath: "key" });
        db.createObjectStore("meta");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

let ready: Promise<IDBDatabase | null> | undefined;

async function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, fallback: T) {
  const db = await (ready ??= open());
  if (!db) return fallback;
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    // 寫入要等交易真的完成才算數
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("這台裝置的儲存空間寫入失敗"));
  });
}

export const all = <T>(store: StoreName) => run<T[]>(store, "readonly", (s) => s.getAll(), []);
export const get = <T>(store: StoreName, key: string) =>
  run<T | undefined>(store, "readonly", (s) => s.get(key), undefined);
export const put = (store: StoreName, value: unknown, key?: string) =>
  run<unknown>(store, "readwrite", (s) => s.put(value, key) as IDBRequest<unknown>, null);
export const del = (store: StoreName, key: string) =>
  run<undefined>(store, "readwrite", (s) => s.delete(key), undefined);

/** 整個刪掉（清除這台裝置的資料時用） */
export async function destroy(): Promise<void> {
  (await ready)?.close();
  ready = Promise.resolve(null);
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
