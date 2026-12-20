import { InputError } from "./entries.ts";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MAX_BYTES = 15 * 1024 * 1024;

export const PHOTO_KEY = /^[0-9a-f]{64}\.(?:jpg|png|webp|gif)$/;
const PHOTO_LINK = /\/photos\/([0-9a-f]{64}\.(?:jpg|png|webp|gif))/g;

/** 找出內文裡引用的照片。 */
export function photoKeysIn(body: string): string[] {
  return [...new Set([...body.matchAll(PHOTO_LINK)].map((m) => m[1]))];
}

/** 存一張照片。檔名用內容的 SHA-256，重複上傳同一張不會多存。 */
export async function savePhoto(
  env: { DB: D1Database; PHOTOS: R2Bucket },
  mime: string,
  data: ArrayBuffer,
): Promise<{ key: string; url: string }> {
  const ext = EXTENSIONS[mime];
  if (!ext) throw new InputError("只接受 JPEG、PNG、WebP、GIF 圖片");
  if (data.byteLength === 0) throw new InputError("檔案是空的");
  if (data.byteLength > MAX_BYTES) throw new InputError("圖片太大（上限 15 MB）");

  const digest = await crypto.subtle.digest("SHA-256", data);
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const key = `${hash}.${ext}`;

  // 已經有就不再寫入：照片只增不改
  if (!(await env.PHOTOS.head(key))) {
    await env.PHOTOS.put(key, data, { httpMetadata: { contentType: mime } });
  }
  await env.DB.prepare(
    `INSERT INTO photos (key, mime, size, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (key) DO NOTHING`,
  )
    .bind(key, mime, data.byteLength, new Date().toISOString())
    .run();

  return { key, url: `/photos/${key}` };
}

export async function servePhoto(bucket: R2Bucket, key: string, request: Request): Promise<Response> {
  if (!PHOTO_KEY.test(key)) return new Response("Not found", { status: 404 });
  const object = await bucket.get(key, { onlyIf: request.headers });
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  // 內容不會變，瀏覽器可以放心長期快取；private 是因為照片只給登入的本人看
  headers.set("cache-control", "private, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");

  // 瀏覽器帶了符合的 etag 時 R2 不回內容
  if (!("body" in object)) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}
