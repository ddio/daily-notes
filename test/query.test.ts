import { test } from "node:test";
import assert from "node:assert/strict";
import { byNewest, filterEntries, tagCounts } from "../src/web/query.ts";

const entry = (id: string, occurred_at: string, body: string, tags: string[] = []) => ({
  id,
  occurred_at,
  body,
  tags,
  created_at: occurred_at,
  updated_at: occurred_at,
});

const notes = [
  entry("a", "2026-12-01T00:00:00.000Z", "早上去爬山", ["生活"]),
  entry("b", "2026-12-03T00:00:00.000Z", "Read a BOOK about tea", ["讀書", "Work"]),
  entry("c", "2026-12-03T00:00:00.000Z", "下午喝茶", ["生活"]),
];

test("由新到舊排序，同時間比 id", () => {
  assert.deepEqual([...notes].sort(byNewest).map((e) => e.id), ["c", "b", "a"]);
});

test("搜尋每個詞都要出現，不分大小寫，也找標籤", () => {
  assert.deepEqual(filterEntries(notes, "book TEA", "").map((e) => e.id), ["b"]);
  assert.deepEqual(filterEntries(notes, "茶", "").map((e) => e.id), ["c"]);
  assert.deepEqual(filterEntries(notes, "讀書", "").map((e) => e.id), ["b"]);
  assert.deepEqual(filterEntries(notes, "茶 爬山", ""), []);
  assert.equal(filterEntries(notes, "  ", ""), notes);
});

test("依標籤篩選可以再加搜尋字", () => {
  assert.deepEqual(filterEntries(notes, "", "生活").map((e) => e.id), ["a", "c"]);
  assert.deepEqual(filterEntries(notes, "茶", "生活").map((e) => e.id), ["c"]);
  assert.deepEqual(filterEntries(notes, "", "work").map((e) => e.id), ["b"]);
});

test("標籤次數，常用的在前", () => {
  assert.deepEqual(tagCounts(notes)[0], { name: "生活", count: 2 });
  assert.equal(tagCounts(notes).length, 3);
});
