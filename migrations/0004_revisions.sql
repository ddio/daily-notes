-- 筆記的舊版本：每次內容有變動，就把改之前的樣子存一份，每篇只留最近三份。
CREATE TABLE entry_revisions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id    TEXT NOT NULL REFERENCES entries(id),
  occurred_at TEXT NOT NULL,
  body        TEXT NOT NULL,
  tags        TEXT NOT NULL,          -- JSON 陣列
  saved_at    TEXT NOT NULL           -- 這個版本當初存檔的時間
);

CREATE INDEX entry_revisions_entry ON entry_revisions (entry_id, id DESC);
