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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (res.status === 401) throw new Error("登入已過期，請重新整理頁面");
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? `發生錯誤（${res.status}）`);
  return data;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function listEntries(opts: { q?: string; tag?: string; before?: string }) {
  const params = new URLSearchParams();
  if (opts.q) params.set("q", opts.q);
  if (opts.tag) params.set("tag", opts.tag);
  if (opts.before) params.set("before", opts.before);
  return request<{ entries: Entry[]; next: string | null }>(`/api/entries?${params}`);
}

export const createEntry = (input: EntryInput) => request<Entry>("/api/entries", json("POST", input));
export const updateEntry = (id: string, input: EntryInput) => request<Entry>(`/api/entries/${id}`, json("PUT", input));
export const deleteEntry = (id: string) => request<{ ok: true }>(`/api/entries/${id}`, { method: "DELETE" });
export const listRevisions = (id: string) =>
  request<{ revisions: Revision[] }>(`/api/entries/${id}/revisions`).then((r) => r.revisions);
export const restoreRevision = (id: string, revision: number) =>
  request<Entry>(`/api/entries/${id}/revisions/${revision}/restore`, { method: "POST" });
export const listTags = () => request<{ tags: TagCount[] }>("/api/tags").then((r) => r.tags);

export const uploadPhoto = (blob: Blob) =>
  request<{ key: string; url: string }>("/api/photos", {
    method: "POST",
    headers: { "content-type": blob.type },
    body: blob,
  });
