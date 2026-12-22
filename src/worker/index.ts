import { Hono } from "hono";
import type { Env } from "./env.ts";
import { authenticate } from "./auth.ts";
import {
  InputError,
  createEntry,
  deleteEntry,
  listEntries,
  listTags,
  parseInput,
  reindexAll,
  putEntry,
  listChanges,
  listRevisions,
  restoreRevision,
} from "./entries.ts";

import { savePhoto, servePhoto } from "./photos.ts";
import { buildExport, runBackup } from "./backup.ts";

const app = new Hono<{ Bindings: Env }>();

app.onError((err, c) => {
  if (err instanceof InputError) return c.json({ error: err.message }, 400);
  console.error(err);
  return c.json({ error: "伺服器發生錯誤" }, 500);
});

// 所有路徑都要先確認是本人，包含靜態檔與照片
app.use("*", async (c, next) => {
  const email = await authenticate(c.req.raw, c.env);
  if (!email) {
    return c.req.path.startsWith("/api/")
      ? c.json({ error: "尚未登入" }, 401)
      : c.text("尚未登入", 401);
  }
  await next();
});

app.get("/api/health", (c) => c.json({ ok: true }));

app.get("/api/entries", async (c) => {
  const limit = Number(c.req.query("limit")) || undefined;
  return c.json(
    await listEntries(c.env.DB, {
      q: c.req.query("q") || undefined,
      tag: c.req.query("tag") || undefined,
      before: c.req.query("before") || undefined,
      limit,
    }),
  );
});

app.post("/api/entries", async (c) => {
  const input = parseInput(await c.req.json().catch(() => null));
  return c.json(await createEntry(c.env.DB, input), 201);
});

app.put("/api/entries/:id", async (c) => {
  const input = parseInput(await c.req.json().catch(() => null));
  const entry = await putEntry(c.env.DB, c.req.param("id"), input);
  if (entry === "gone") return c.json({ error: "這篇筆記已經刪除了" }, 410);
  return entry ? c.json(entry) : c.json({ error: "找不到這篇筆記" }, 404);
});

// 同步：上次游標之後有變動的筆記
app.get("/api/sync", async (c) => c.json(await listChanges(c.env.DB, c.req.query("since") || undefined)));

// 舊版本：列出、復原
app.get("/api/entries/:id/revisions", async (c) =>
  c.json({ revisions: await listRevisions(c.env.DB, c.req.param("id")) }),
);

app.post("/api/entries/:id/revisions/:revision/restore", async (c) => {
  const entry = await restoreRevision(c.env.DB, c.req.param("id"), Number(c.req.param("revision")));
  return entry ? c.json(entry) : c.json({ error: "找不到這個版本" }, 404);
});

app.delete("/api/entries/:id", async (c) => {
  const ok = await deleteEntry(c.env.DB, c.req.param("id"));
  return ok ? c.json({ ok: true }) : c.json({ error: "找不到這篇筆記" }, 404);
});

app.get("/api/tags", async (c) => c.json({ tags: await listTags(c.env.DB) }));

app.post("/api/photos", async (c) => {
  const mime = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return c.json(await savePhoto(c.env, mime, await c.req.arrayBuffer()), 201);
});

app.get("/photos/:key", (c) => servePhoto(c.env.PHOTOS, c.req.param("key"), c.req.raw));

// 下載完整匯出檔（筆記、標籤、照片清單）
app.get("/api/export", async (c) => {
  const data = await buildExport(c.env.DB);
  c.header("content-disposition", `attachment; filename="notes-${data.exported_at.slice(0, 10)}.json"`);
  return c.json(data);
});

app.post("/api/reindex", async (c) => c.json({ indexed: await reindexAll(c.env.DB) }));

app.all("/api/*", (c) => c.json({ error: "沒有這個 API" }, 404));

// 其餘路徑交給靜態檔（單頁應用）
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  // 每天排程備份（時間設定在 wrangler.jsonc）
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runBackup(env).then((key) => console.log(`備份完成：${key}`)));
  },
} satisfies ExportedHandler<Env>;
