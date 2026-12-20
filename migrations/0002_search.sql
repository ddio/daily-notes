-- 全文搜尋索引。用 trigram 斷詞才能搜中文（預設斷詞只認空白分隔的字）。
-- tags 與 keywords（照片關鍵字）一起放進來，搜尋時一併比對。
-- 這張表由程式在存檔時整筆重建，不靠 trigger，資料壞了隨時可以重灌。
CREATE VIRTUAL TABLE entries_fts USING fts5 (
  entry_id UNINDEXED,
  body,
  tags,
  keywords,
  tokenize = 'trigram'
);
