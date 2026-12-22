/**
 * 筆記的本機副本與同步。
 *
 * 畫面只讀寫這裡：存檔先寫進這台裝置（IndexedDB），再排隊送到伺服器，所以離線也能看、能寫。
 * 開啟、回到前景、恢復連線時自動同步：先把排隊的改動送出去，再把伺服器上有變動的拿回來。
 * 同一篇筆記在兩台裝置都改過時，後送到的蓋過先送到的；被蓋掉的那份在伺服器的「舊版本」裡找得回來。
 */
import { useEffect, useState } from "preact/hooks";
import * as api from "./api";
import type { Entry, EntryInput } from "./api";
import { AuthError, HttpError, NetworkError } from "./api";
import * as db from "./db";
import { byNewest, sameContent } from "./query";

/** 排隊中的改動：每篇筆記最多一筆，新的蓋掉舊的 */
type Op = {
  id: string;
  kind: "put" | "delete";
  input?: { body: string; occurred_at: string; tags: string[] };
  seq: number;
  failed?: string;
};

export type SyncStatus = {
  loaded: boolean; // 本機資料讀完了沒
  online: boolean; // 上一次有沒有連上伺服器
  syncing: boolean;
  pending: number; // 還沒送出去的筆記與照片數
  failed: number; // 伺服器不收的改動數
  needLogin: boolean;
  error: string;
  lastSync: string | null;
};

export const PHOTO_CACHE = "notes-photos";
const PHOTO_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const entries = new Map<string, Entry>();
const ops = new Map<string, Op>();
const photos = new Map<string, Blob>();
let cursor = "";
let seq = 0;
let sorted: Entry[] = [];
let status: SyncStatus = {
  loaded: false,
  online: navigator.onLine,
  syncing: false,
  pending: 0,
  failed: 0,
  needLogin: false,
  error: "",
  lastSync: null,
};

const listeners = new Set<() => void>();
function emit(patch: Partial<SyncStatus> = {}, entriesChanged = false) {
  if (entriesChanged) sorted = [...entries.values()].sort(byNewest);
  const failed = [...ops.values()].filter((op) => op.failed).length;
  status = { ...status, ...patch, pending: ops.size - failed + photos.size, failed };
  listeners.forEach((fn) => fn());
}

/** 目前的筆記（由新到舊）與同步狀態；有變動時元件會重畫。 */
export function useStore(): { entries: Entry[]; status: SyncStatus } {
  const [, redraw] = useState(0);
  useEffect(() => {
    const fn = () => redraw((n) => n + 1);
    listeners.add(fn);
    fn(); // 掛上去之前可能已經變了
    return () => void listeners.delete(fn);
  }, []);
  return { entries: sorted, status };
}

export const getEntry = (id: string) => entries.get(id);

// ---- 本機寫入 ----

async function queue(op: Omit<Op, "seq">) {
  const next = { ...op, seq: ++seq };
  ops.set(op.id, next);
  await db.put("outbox", next);
}

/** 存一篇筆記（id 給 null 代表新增）。寫進這台裝置就算完成，送上伺服器在背景做。 */
export async function saveEntry(id: string | null, input: EntryInput): Promise<Entry> {
  const now = new Date().toISOString();
  const current = id ? entries.get(id) : undefined;
  const content = { body: input.body.trim(), occurred_at: input.occurred_at ?? now, tags: input.tags };
  if (!content.body) throw new Error("內容不能是空的");
  if (current && sameContent(current, content)) return current;

  const entry: Entry = {
    id: id ?? crypto.randomUUID(),
    ...content,
    created_at: current?.created_at ?? now,
    updated_at: now,
  };
  await db.put("entries", entry);
  await queue({ id: entry.id, kind: "put", input: content });
  entries.set(entry.id, entry);
  emit({}, true);
  keepStorage();
  void sync();
  return entry;
}

export async function removeEntry(id: string): Promise<void> {
  await queue({ id, kind: "delete" });
  await db.del("entries", id);
  entries.delete(id);
  emit({}, true);
  void sync();
}

/** 伺服器直接給的最新內容（例如復原舊版本之後），照著更新本機。 */
export async function adopt(entry: Entry): Promise<void> {
  await db.put("entries", entry);
  entries.set(entry.id, entry);
  emit({}, true);
}

/**
 * 加一張照片，回傳可以放進內文的網址。
 * 網址由內容算出來（和伺服器的算法一樣），所以離線時就能先決定；照片先放進這台裝置的快取馬上能顯示，
 * 再排隊上傳。
 */
export async function addPhoto(blob: Blob): Promise<string> {
  const ext = PHOTO_EXTENSIONS[blob.type];
  if (!ext) throw new Error("只接受 JPEG、PNG、WebP、GIF 圖片");
  if (blob.size > MAX_PHOTO_BYTES) throw new Error("圖片太大（上限 15 MB）");
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const key = `${hash}.${ext}`;
  const url = `/photos/${key}`;

  let cached = false;
  try {
    const cache = await caches.open(PHOTO_CACHE);
    await cache.put(url, new Response(blob, { headers: { "content-type": blob.type } }));
    cached = Boolean(navigator.serviceWorker?.controller);
  } catch {
    // 沒有快取可用就只能等上傳完
  }
  photos.set(key, blob);
  await db.put("photos", { key, blob });
  emit();

  if (cached) {
    void sync();
  } else {
    // 沒有背景程式幫忙從快取拿圖，得真的傳上去才顯示得出來
    try {
      await uploadPhotos();
    } catch (e) {
      photos.delete(key);
      await db.del("photos", key);
      emit();
      throw e;
    }
  }
  return url;
}

let askedToPersist = false;
/** 請瀏覽器不要在空間不足時自動清掉這裡的資料 */
function keepStorage() {
  if (askedToPersist) return;
  askedToPersist = true;
  void navigator.storage?.persist?.().catch(() => false);
}

// ---- 同步 ----

async function uploadPhotos() {
  for (const [key, blob] of [...photos]) {
    await api.uploadPhoto(blob);
    photos.delete(key);
    await db.del("photos", key);
    emit();
  }
}

/** 這筆排隊的改動處理完了；期間使用者若又改了同一篇，就留著等下一輪。 */
async function settle(op: Op): Promise<boolean> {
  if (ops.get(op.id)?.seq !== op.seq) return false;
  ops.delete(op.id);
  await db.del("outbox", op.id);
  return true;
}

async function pushOps() {
  for (const op of [...ops.values()]) {
    if (op.failed) continue;
    try {
      if (op.kind === "put") {
        const saved = await api.putEntry(op.id, op.input!);
        if (await settle(op)) {
          entries.set(saved.id, saved);
          await db.put("entries", saved);
        }
      } else {
        await api.deleteEntry(op.id);
        await settle(op);
      }
    } catch (e) {
      if (!(e instanceof HttpError) || e.status >= 500) throw e;
      if (op.kind === "delete" && e.status === 404) {
        await settle(op); // 本來就不在伺服器上
      } else if (e.status === 410) {
        // 別台裝置已經刪掉這篇
        if (await settle(op)) {
          entries.delete(op.id);
          await db.del("entries", op.id);
        }
      } else if (ops.get(op.id)?.seq === op.seq) {
        // 伺服器不收（例如內容太長）：留在這台裝置上，標記起來不再重送
        const failed = { ...op, failed: e.message };
        ops.set(op.id, failed);
        await db.put("outbox", failed);
      }
    }
    emit({}, true);
  }
}

async function pull() {
  for (;;) {
    const page = await api.listChanges(cursor);
    for (const entry of page.entries) {
      if (ops.has(entry.id)) continue; // 這台有還沒送出的改動，以這台為準
      entries.set(entry.id, entry);
      await db.put("entries", entry);
    }
    for (const id of page.deleted) {
      if (ops.has(id)) continue;
      entries.delete(id);
      await db.del("entries", id);
    }
    cursor = page.cursor;
    await db.put("meta", cursor, "cursor");
    emit({}, true);
    if (!page.more) return;
  }
}

let running: Promise<void> | null = null;
let again = false;
let lastAttempt = 0;

/** 同步一輪。已經在跑就等它跑完再補一輪，確保剛寫的也送得出去。 */
export function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      lastAttempt = Date.now();
      if (!navigator.onLine) {
        emit({ online: false });
        break;
      }
      emit({ syncing: true });
      try {
        await uploadPhotos();
        await pushOps();
        await pull();
        const lastSync = new Date().toISOString();
        await db.put("meta", lastSync, "lastSync");
        emit({ syncing: false, online: true, needLogin: false, error: "", lastSync });
      } catch (e) {
        if (e instanceof AuthError) emit({ syncing: false, online: true, needLogin: true });
        else if (e instanceof NetworkError) emit({ syncing: false, online: false });
        else emit({ syncing: false, online: true, error: (e as Error).message });
        break;
      }
    } while (again);
    running = null;
  })();
  return running;
}

/** 啟動：先把這台裝置上的資料拿出來顯示，再去同步。 */
export async function start(): Promise<void> {
  try {
    const [savedEntries, savedOps, savedPhotos, savedCursor, lastSync] = await Promise.all([
      db.all<Entry>("entries"),
      db.all<Op>("outbox"),
      db.all<{ key: string; blob: Blob }>("photos"),
      db.get<string>("meta", "cursor"),
      db.get<string>("meta", "lastSync"),
    ]);
    for (const entry of savedEntries) entries.set(entry.id, entry);
    for (const op of savedOps) {
      // 上次伺服器不收的，重新開啟時再試一次
      ops.set(op.id, { ...op, failed: undefined });
      seq = Math.max(seq, op.seq);
    }
    for (const photo of savedPhotos) photos.set(photo.key, photo.blob);
    cursor = savedCursor ?? "";
    emit({ loaded: true, lastSync: lastSync ?? null }, true);
  } catch {
    emit({ loaded: true });
  }

  window.addEventListener("online", () => void sync());
  window.addEventListener("offline", () => emit({ online: false }));
  document.addEventListener("visibilitychange", () => {
    // 回到前景時同步；剛同步過就不重複
    if (document.visibilityState === "visible" && Date.now() - lastAttempt > 15_000) void sync();
  });
  await sync();
}

/** 清掉這台裝置上的所有資料（筆記副本、照片快取、離線用的程式），然後重新載入。 */
export async function clearDevice(): Promise<void> {
  await db.destroy();
  try {
    for (const name of await caches.keys()) await caches.delete(name);
    for (const reg of (await navigator.serviceWorker?.getRegistrations()) ?? []) await reg.unregister();
  } catch {
    // 清不掉的就算了，資料庫已經刪了
  }
  location.reload();
}
