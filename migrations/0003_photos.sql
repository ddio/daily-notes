-- 照片本體放在 R2，這裡只記錄有哪些。key 是內容雜湊加副檔名，所以同一張照片只會存一份，也永遠不會被覆寫。
CREATE TABLE photos (
  key        TEXT PRIMARY KEY,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  keywords   TEXT            -- 自動擷取的關鍵字（之後接 Claude API），沒有就是 NULL
);

-- 哪篇筆記用了哪些照片：存檔時從內文的圖片連結解析出來。
CREATE TABLE entry_photos (
  entry_id  TEXT NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  photo_key TEXT NOT NULL,
  PRIMARY KEY (entry_id, photo_key)
) WITHOUT ROWID;
CREATE INDEX entry_photos_by_photo ON entry_photos (photo_key);
