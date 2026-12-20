import { Hono } from "hono";
import type { Env } from "./env";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true }));

// 其餘路徑交給靜態檔（單頁應用）
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
