import type { Entry, TagCount } from "./api";

/** 由新到舊：先比發生時間，再比 id，和伺服器的排序一致 */
export function byNewest(a: Entry, b: Entry): number {
  if (a.occurred_at !== b.occurred_at) return a.occurred_at < b.occurred_at ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** 在本機篩選：搜尋字用空白切開，每個詞都要出現在內文或標籤裡；標籤不分大小寫。 */
export function filterEntries(entries: Entry[], search: string, tag: string): Entry[] {
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const wanted = tag.toLowerCase();
  if (!terms.length && !wanted) return entries;
  return entries.filter((entry) => {
    if (wanted && !entry.tags.some((t) => t.toLowerCase() === wanted)) return false;
    if (!terms.length) return true;
    const text = `${entry.body}\n${entry.tags.join("\n")}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

/** 所有標籤與使用次數，常用的排前面 */
export function tagCounts(entries: Entry[]): TagCount[] {
  const counts = new Map<string, TagCount>();
  for (const entry of entries) {
    for (const name of entry.tags) {
      const key = name.toLowerCase();
      const found = counts.get(key);
      if (found) found.count++;
      else counts.set(key, { name, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** 內文、時間、標籤都一樣就算沒變 */
export function sameContent(
  a: { body: string; occurred_at: string; tags: string[] },
  b: { body: string; occurred_at: string; tags: string[] },
): boolean {
  const key = (tags: string[]) => tags.map((t) => t.toLowerCase()).sort().join("\n");
  return (
    a.body === b.body &&
    new Date(a.occurred_at).getTime() === new Date(b.occurred_at).getTime() &&
    key(a.tags) === key(b.tags)
  );
}
