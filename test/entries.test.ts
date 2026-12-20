import { test } from "node:test";
import assert from "node:assert/strict";
import { InputError, normalizeTags, parseInput, searchTerms } from "../src/worker/entries.ts";
import { photoKeysIn } from "../src/worker/photos.ts";

test("標籤會去掉 #、空白並不分大小寫去重", () => {
  assert.deepEqual(normalizeTags(["#生活", " 生活 ", "Work", "work", "", 3, "讀  書"]), ["生活", "Work", "讀 書"]);
  assert.deepEqual(normalizeTags("不是陣列"), []);
});

test("沒給時間就用現在，有給就轉成 UTC", () => {
  const before = Date.now();
  const a = parseInput({ body: " 內容 " });
  assert.equal(a.body, "內容");
  assert.ok(Date.parse(a.occurred_at) >= before);
  assert.equal(parseInput({ body: "x", occurred_at: "2026-12-01T08:00:00+08:00" }).occurred_at, "2026-12-01T00:00:00.000Z");
});

test("空內容與壞日期會被拒絕", () => {
  assert.throws(() => parseInput({ body: "  " }), InputError);
  assert.throws(() => parseInput({ body: "x", occurred_at: "昨天" }), InputError);
  assert.throws(() => parseInput(null), InputError);
});

test("搜尋字串用空白切詞", () => {
  assert.deepEqual(searchTerms("  公園　五色鳥 "), ["公園", "五色鳥"]);
  assert.deepEqual(searchTerms(undefined), []);
});

test("從內文找出引用的照片", () => {
  const k = "a".repeat(64);
  assert.deepEqual(photoKeysIn(`![](/photos/${k}.jpg) 文字 ![x](/photos/${k}.jpg) ![](/photos/${"b".repeat(64)}.png)`), [
    `${k}.jpg`,
    `${"b".repeat(64)}.png`,
  ]);
  assert.deepEqual(photoKeysIn("![](/photos/short.jpg)"), []);
});
