export type Entry = {
  id: string;
  occurred_at: string;
  body: string;
  created_at: string;
  updated_at: string;
  tags: string[];
};
export type Revision = { id: number; occurred_at: string; body: string; tags: string[]; saved_at: string };
export type TagCount = { name: string; count: number };
export type EntryInput = { body: string; occurred_at: string | null; tags: string[] };

/** 連不上伺服器（離線、訊號不好） */
export class NetworkError extends Error {}
/** 登入過期，要重新登入 */
export class AuthError extends Error {}
/** 伺服器回了錯誤 */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    // 登入過期時前面的登入閘門會把請求轉去登入頁；不跟著轉，才分得出「要登入」和「沒網路」
    res = await fetch(path, { ...init, redirect: "manual" });
  } catch {
    throw new NetworkError("連不上伺服器");
  }
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError("登入已過期，請重新登入");
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new HttpError(res.status, data?.error ?? `發生錯誤（${res.status}）`);
  return data;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** 有就更新、沒有就用這個 id 新增 */
export const putEntry = (id: string, input: EntryInput) => request<Entry>(`/api/entries/${id}`, json("PUT", input));
export const listChanges = (since: string) =>
  request<{ entries: Entry[]; deleted: string[]; cursor: string; more: boolean }>(
    `/api/sync?since=${encodeURIComponent(since)}`,
  );
export const deleteEntry = (id: string) => request<{ ok: true }>(`/api/entries/${id}`, { method: "DELETE" });
export const listRevisions = (id: string) =>
  request<{ revisions: Revision[] }>(`/api/entries/${id}/revisions`).then((r) => r.revisions);
export const restoreRevision = (id: string, revision: number) =>
  request<Entry>(`/api/entries/${id}/revisions/${revision}/restore`, { method: "POST" });

export const uploadPhoto = (blob: Blob) =>
  request<{ key: string; url: string }>("/api/photos", {
    method: "POST",
    headers: { "content-type": blob.type },
    body: blob,
  });
