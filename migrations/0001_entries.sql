-- 筆記本體。occurred_at 是使用者指定的「發生時間」，預設為寫下的當下；都存成 UTC 的 ISO 8601。
CREATE TABLE entries (
  id          TEXT PRIMARY KEY,
  occurred_at TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT            -- 軟刪除：有值代表已刪，資料保留以便復原
);
CREATE INDEX entries_by_time ON entries (occurred_at DESC, id DESC);

CREATE TABLE tags (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE entry_tags (
  entry_id TEXT    NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX entry_tags_by_tag ON entry_tags (tag_id);
