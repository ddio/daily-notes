/**
 * 備份與匯出。
 *
 * 匯出檔是一份 JSON，裡面每篇筆記的內文就是 Markdown 原文，所以它同時是遷移格式：
 * 搬家時讀這份 JSON 加上 R2 裡的照片就夠了，不需要還原資料庫。
 * 已刪除的筆記也會包含在內（帶 deleted_at），以便誤刪時救回。
 */
export type Export = {
  format: "notes-export";
  version: 1;
  exported_at: string;
  entries: {
    id: string;
    occurred_at: string;
    created_at: string;
    updated_at: string;
    deleted_at: string | null;
    tags: string[];
    body: string;
  }[];
  revisions: { entry_id: string; occurred_at: string; body: string; tags: string[]; saved_at: string }[];
  photos: { key: string; mime: string; size: number; created_at: string; keywords: string | null }[];
};

export async function buildExport(db: D1Database): Promise<Export> {
  const [entries, tags, photos, revisions] = await db.batch([
    db.prepare(
      `SELECT id, occurred_at, created_at, updated_at, deleted_at, body FROM entries ORDER BY occurred_at, id`,
    ),
    db.prepare(
      `SELECT et.entry_id, t.name FROM entry_tags et JOIN tags t ON t.id = et.tag_id ORDER BY t.name`,
    ),
    db.prepare(`SELECT key, mime, size, created_at, keywords FROM photos ORDER BY created_at, key`),
    db.prepare(`SELECT entry_id, occurred_at, body, tags, saved_at FROM entry_revisions ORDER BY id`),
  ]);

  const tagsByEntry = new Map<string, string[]>();
  for (const row of tags.results as { entry_id: string; name: string }[]) {
    const list = tagsByEntry.get(row.entry_id) ?? [];
    list.push(row.name);
    tagsByEntry.set(row.entry_id, list);
  }

  return {
    format: "notes-export",
    version: 1,
    exported_at: new Date().toISOString(),
    entries: (entries.results as Omit<Export["entries"][number], "tags">[]).map((e) => ({
      id: e.id,
      occurred_at: e.occurred_at,
      created_at: e.created_at,
      updated_at: e.updated_at,
      deleted_at: e.deleted_at,
      tags: tagsByEntry.get(e.id) ?? [],
      body: e.body,
    })),
    revisions: (revisions.results as (Omit<Export["revisions"][number], "tags"> & { tags: string })[]).map((r) => ({
      ...r,
      tags: JSON.parse(r.tags) as string[],
    })),
    photos: photos.results as Export["photos"],
  };
}

/** 排程備份：把匯出檔寫進 R2 的 backups/ 底下，檔名帶日期，不覆寫舊的。 */
export async function runBackup(env: { DB: D1Database; PHOTOS: R2Bucket }): Promise<string> {
  const data = await buildExport(env.DB);
  const key = `backups/notes-${data.exported_at.slice(0, 10)}.json`;
  await env.PHOTOS.put(key, JSON.stringify(data, null, 2), {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });
  return key;
}
