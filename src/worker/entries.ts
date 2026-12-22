import { photoKeysIn } from "./photos.ts";

export type Entry = {
  id: string;
  occurred_at: string;
  body: string;
  created_at: string;
  updated_at: string;
  tags: string[];
};

export type EntryInput = { body: string; occurred_at: string; tags: string[] };

export class InputError extends Error {}

const MAX_BODY = 100_000;
const MAX_TAGS = 30;
const MAX_TAG_LENGTH = 40;

/** 整理標籤：去掉開頭的 #、前後空白，不分大小寫去重。 */
export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const name = item.replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.slice(0, MAX_TAGS);
}

export function parseInput(raw: unknown): EntryInput {
  const data = (raw ?? {}) as Record<string, unknown>;
  const body = typeof data.body === "string" ? data.body.trim() : "";
  if (!body) throw new InputError("內容不能是空的");
  if (body.length > MAX_BODY) throw new InputError("內容太長");

  // 沒給時間就用現在
  const when = data.occurred_at == null || data.occurred_at === "" ? new Date() : new Date(String(data.occurred_at));
  if (Number.isNaN(when.getTime())) throw new InputError("日期時間格式不正確");

  return { body, occurred_at: when.toISOString(), tags: normalizeTags(data.tags) };
}

type Row = Omit<Entry, "tags">;

/** 把搜尋字串用空白切成多個詞，每個詞都要出現（AND）。 */
export function searchTerms(q: string | undefined): string[] {
  return (q ?? "").split(/\s+/).filter(Boolean).slice(0, 8);
}

/** 重建一篇筆記的搜尋索引。放在寫入的同一個 batch 最後面。 */
export function reindexStatements(db: D1Database, id: string): D1PreparedStatement[] {
  return [
    db.prepare(`DELETE FROM entries_fts WHERE entry_id = ?1`).bind(id),
    db
      .prepare(
        `INSERT INTO entries_fts (entry_id, body, tags, keywords)
         SELECT e.id, e.body,
                COALESCE((SELECT group_concat(t.name, ' ') FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id), ''),
                COALESCE((SELECT group_concat(p.keywords, ' ') FROM entry_photos ep JOIN photos p ON p.key = ep.photo_key WHERE ep.entry_id = e.id), '')
           FROM entries e
          WHERE e.id = ?1 AND e.deleted_at IS NULL`,
      )
      .bind(id),
  ];
}

async function attachTags(db: D1Database, rows: Row[]): Promise<Entry[]> {
  if (rows.length === 0) return [];
  const { results } = await db
    .prepare(
      `SELECT et.entry_id, t.name
         FROM entry_tags et JOIN tags t ON t.id = et.tag_id
        WHERE et.entry_id IN (SELECT value FROM json_each(?1))
        ORDER BY t.name`,
    )
    .bind(JSON.stringify(rows.map((r) => r.id)))
    .all<{ entry_id: string; name: string }>();
  const byEntry = new Map<string, string[]>();
  for (const r of results) {
    const list = byEntry.get(r.entry_id) ?? [];
    list.push(r.name);
    byEntry.set(r.entry_id, list);
  }
  return rows.map((r) => ({ ...r, tags: byEntry.get(r.id) ?? [] }));
}

export type ListOptions = { q?: string; tag?: string; before?: string; limit?: number };

/** 依發生時間由新到舊列出。before 是上一頁最後一筆的游標（occurred_at|id）。 */
export async function listEntries(db: D1Database, opts: ListOptions): Promise<{ entries: Entry[]; next: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  const where: string[] = ["e.deleted_at IS NULL"];
  const args: unknown[] = [];

  if (opts.tag) {
    args.push(opts.tag);
    where.push(
      `e.id IN (SELECT et.entry_id FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE t.name = ?${args.length})`,
    );
  }
  for (const term of searchTerms(opts.q)) {
    if ([...term].length >= 3) {
      // trigram 索引至少要三個字才查得到；用雙引號包成片語，避免被當成 FTS 語法
      args.push(`"${term.replaceAll('"', '""')}"`);
      where.push(`e.id IN (SELECT entry_id FROM entries_fts WHERE entries_fts MATCH ?${args.length})`);
    } else {
      // 一兩個字（中文很常見）退回逐筆比對，個人資料量下夠快
      args.push(`%${term.replace(/[\\%_]/g, "\\$&")}%`);
      const n = args.length;
      where.push(
        `e.id IN (SELECT entry_id FROM entries_fts
                   WHERE body LIKE ?${n} ESCAPE '\\' OR tags LIKE ?${n} ESCAPE '\\' OR keywords LIKE ?${n} ESCAPE '\\')`,
      );
    }
  }
  if (opts.before) {
    const sep = opts.before.lastIndexOf("|");
    if (sep > 0) {
      args.push(opts.before.slice(0, sep), opts.before.slice(sep + 1));
      where.push(`(e.occurred_at, e.id) < (?${args.length - 1}, ?${args.length})`);
    }
  }

  args.push(limit + 1);
  const { results } = await db
    .prepare(
      `SELECT e.id, e.occurred_at, e.body, e.created_at, e.updated_at
         FROM entries e
        WHERE ${where.join(" AND ")}
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT ?${args.length}`,
    )
    .bind(...args)
    .all<Row>();

  const page = results.slice(0, limit);
  const last = page[page.length - 1];
  const next = results.length > limit && last ? `${last.occurred_at}|${last.id}` : null;
  return { entries: await attachTags(db, page), next };
}

export async function getEntry(db: D1Database, id: string): Promise<Entry | null> {
  const row = await db
    .prepare(`SELECT id, occurred_at, body, created_at, updated_at FROM entries WHERE id = ?1 AND deleted_at IS NULL`)
    .bind(id)
    .first<Row>();
  if (!row) return null;
  return (await attachTags(db, [row]))[0];
}

/** 把一篇筆記的標籤換成指定的清單。回傳要放進同一個 batch 的敘述。 */
function tagStatements(db: D1Database, id: string, tags: string[]): D1PreparedStatement[] {
  const stmts = [db.prepare(`DELETE FROM entry_tags WHERE entry_id = ?1`).bind(id)];
  for (const name of tags) {
    stmts.push(db.prepare(`INSERT INTO tags (name) VALUES (?1) ON CONFLICT (name) DO NOTHING`).bind(name));
    stmts.push(
      db
        .prepare(`INSERT INTO entry_tags (entry_id, tag_id) SELECT ?1, id FROM tags WHERE name = ?2`)
        .bind(id, name),
    );
  }
  // 沒有任何筆記在用的標籤就清掉，自動完成才不會越積越多
  stmts.push(db.prepare(`DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM entry_tags)`));
  return stmts;
}

/** 依內文裡的圖片連結，更新這篇筆記用到的照片清單。 */
function photoStatements(db: D1Database, id: string, body: string): D1PreparedStatement[] {
  return [
    db.prepare(`DELETE FROM entry_photos WHERE entry_id = ?1`).bind(id),
    ...photoKeysIn(body).map((key) =>
      db.prepare(`INSERT INTO entry_photos (entry_id, photo_key) VALUES (?1, ?2)`).bind(id, key),
    ),
  ];
}

export async function createEntry(db: D1Database, input: EntryInput, id: string = crypto.randomUUID()): Promise<Entry> {
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(`INSERT INTO entries (id, occurred_at, body, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)`)
      .bind(id, input.occurred_at, input.body, now),
    ...tagStatements(db, id, input.tags),
    ...photoStatements(db, id, input.body),
    ...reindexStatements(db, id),
  ]);
  return (await getEntry(db, id))!;
}

/** 筆記 id 的格式（UUID）。離線時由瀏覽器自己產生，所以要檢查。 */
export const ENTRY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * 有就更新、沒有就用指定的 id 新增。離線寫的筆記連上線後走這條路補送，
 * 重送幾次結果都一樣。已經在別台裝置刪掉的回傳 "gone"，不會讓它復活。
 */
export async function putEntry(db: D1Database, id: string, input: EntryInput): Promise<Entry | "gone" | null> {
  const row = await db.prepare(`SELECT deleted_at FROM entries WHERE id = ?1`).bind(id).first<{ deleted_at: string | null }>();
  if (row) return row.deleted_at ? "gone" : updateEntry(db, id, input);
  if (!ENTRY_ID.test(id)) return null;
  return createEntry(db, input, id);
}

const CHANGES_PER_PAGE = 300;
/** 游標往回留的緩衝：寫入的時間戳記比實際寫進資料庫早一點點，留一分鐘才不會漏 */
const CURSOR_SLACK_MS = 60_000;

export type Changes = { entries: Entry[]; deleted: string[]; cursor: string; more: boolean };

/** 把游標拆成（時間, id）。格式是「時間|id」，沒有就從頭開始。 */
export function parseCursor(cursor: string | undefined): [string, string] {
  const value = cursor ?? "";
  const sep = value.indexOf("|");
  return sep < 0 ? [value, ""] : [value.slice(0, sep), value.slice(sep + 1)];
}

/**
 * 從游標之後有變動的筆記（新增、修改、刪除），給各裝置同步用。
 * 同一筆變動可能送不只一次，接收端照單全收即可。第一次同步（沒有游標）不送已刪除的。
 */
export async function listChanges(db: D1Database, cursor: string | undefined, now = new Date()): Promise<Changes> {
  const [time, afterId] = parseCursor(cursor);
  const { results } = await db
    .prepare(
      `SELECT id, occurred_at, body, created_at, updated_at, deleted_at, changed
         FROM (SELECT *, MAX(updated_at, COALESCE(deleted_at, '')) AS changed FROM entries)
        WHERE (changed, id) > (?1, ?2) ${time ? "" : "AND deleted_at IS NULL"}
        ORDER BY changed, id
        LIMIT ?3`,
    )
    .bind(time, afterId, CHANGES_PER_PAGE + 1)
    .all<Row & { deleted_at: string | null; changed: string }>();

  const more = results.length > CHANGES_PER_PAGE;
  const page = results.slice(0, CHANGES_PER_PAGE);
  const last = page[page.length - 1];
  const live = page.filter((r) => !r.deleted_at).map(({ deleted_at: _d, changed: _c, ...row }) => row);
  return {
    entries: await attachTags(db, live),
    deleted: page.filter((r) => r.deleted_at).map((r) => r.id),
    cursor: more && last ? `${last.changed}|${last.id}` : `${new Date(now.getTime() - CURSOR_SLACK_MS).toISOString()}|`,
    more,
  };
}

/** 每篇筆記保留幾份舊版本 */
export const REVISIONS_KEPT = 3;

export type Revision = { id: number; occurred_at: string; body: string; tags: string[]; saved_at: string };

/** 內文、時間、標籤都一樣就算沒變。標籤不分順序與大小寫。 */
export function sameContent(
  a: { body: string; occurred_at: string; tags: string[] },
  b: { body: string; occurred_at: string; tags: string[] },
): boolean {
  const key = (tags: string[]) =>
    tags
      .map((t) => t.toLowerCase())
      .sort()
      .join("\n");
  return (
    a.body === b.body &&
    new Date(a.occurred_at).getTime() === new Date(b.occurred_at).getTime() &&
    key(a.tags) === key(b.tags)
  );
}

/** 更新筆記。內容真的有變才寫入，並把改之前的樣子存成一份舊版本。 */
export async function updateEntry(db: D1Database, id: string, input: EntryInput): Promise<Entry | null> {
  const current = await getEntry(db, id);
  if (!current) return null;
  if (sameContent(current, input)) return current;
  await db.batch([
    db
      .prepare(
        `INSERT INTO entry_revisions (entry_id, occurred_at, body, tags, saved_at) VALUES (?1, ?2, ?3, ?4, ?5)`,
      )
      .bind(id, current.occurred_at, current.body, JSON.stringify(current.tags), current.updated_at),
    db
      .prepare(
        `DELETE FROM entry_revisions
          WHERE entry_id = ?1
            AND id NOT IN (SELECT id FROM entry_revisions WHERE entry_id = ?1 ORDER BY id DESC LIMIT ?2)`,
      )
      .bind(id, REVISIONS_KEPT),
    db
      .prepare(`UPDATE entries SET occurred_at = ?2, body = ?3, updated_at = ?4 WHERE id = ?1`)
      .bind(id, input.occurred_at, input.body, new Date().toISOString()),
    ...tagStatements(db, id, input.tags),
    ...photoStatements(db, id, input.body),
    ...reindexStatements(db, id),
  ]);
  return getEntry(db, id);
}

/** 一篇筆記的舊版本，新的在前。 */
export async function listRevisions(db: D1Database, id: string): Promise<Revision[]> {
  const { results } = await db
    .prepare(
      `SELECT id, occurred_at, body, tags, saved_at FROM entry_revisions WHERE entry_id = ?1 ORDER BY id DESC LIMIT ?2`,
    )
    .bind(id, REVISIONS_KEPT)
    .all<Omit<Revision, "tags"> & { tags: string }>();
  return results.map((r) => ({ ...r, tags: JSON.parse(r.tags) as string[] }));
}

/** 復原成某個舊版本。走一般的更新流程，所以復原前的樣子也會被存成舊版本，復原本身可以再反悔。 */
export async function restoreRevision(db: D1Database, id: string, revisionId: number): Promise<Entry | null> {
  const revision = (await listRevisions(db, id)).find((r) => r.id === revisionId);
  if (!revision) return null;
  return updateEntry(db, id, { body: revision.body, occurred_at: revision.occurred_at, tags: revision.tags });
}

/** 軟刪除：只標記時間，內容與照片都保留。 */
export async function deleteEntry(db: D1Database, id: string): Promise<boolean> {
  const [res] = await db.batch([
    db
      .prepare(`UPDATE entries SET deleted_at = ?2 WHERE id = ?1 AND deleted_at IS NULL`)
      .bind(id, new Date().toISOString()),
    db.prepare(`DELETE FROM entries_fts WHERE entry_id = ?1`).bind(id),
  ]);
  return res.meta.changes > 0;
}

/** 所有標籤與使用次數，給自動完成用。已刪除的筆記不算。 */
export async function listTags(db: D1Database): Promise<{ name: string; count: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT t.name, COUNT(*) AS count
         FROM tags t
         JOIN entry_tags et ON et.tag_id = t.id
         JOIN entries e ON e.id = et.entry_id AND e.deleted_at IS NULL
        GROUP BY t.id
        ORDER BY count DESC, t.name`,
    )
    .all<{ name: string; count: number }>();
  return results;
}

/** 整個搜尋索引重灌一次。索引與資料不同步時（例如從備份還原後）使用。 */
export async function reindexAll(db: D1Database): Promise<number> {
  await db.batch([
    db.prepare(`DELETE FROM entries_fts`),
    db.prepare(
      `INSERT INTO entries_fts (entry_id, body, tags, keywords)
       SELECT e.id, e.body,
              COALESCE((SELECT group_concat(t.name, ' ') FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id), ''),
              COALESCE((SELECT group_concat(p.keywords, ' ') FROM entry_photos ep JOIN photos p ON p.key = ep.photo_key WHERE ep.entry_id = e.id), '')
         FROM entries e
        WHERE e.deleted_at IS NULL`,
    ),
  ]);
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM entries_fts`).first<{ n: number }>();
  return row?.n ?? 0;
}
