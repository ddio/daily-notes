import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import * as api from "./api";
import type { Entry, TagCount } from "./api";
import { Composer } from "./Composer";
import { EntryCard } from "./EntryCard";
import { Lightbox } from "./Lightbox";
import { dayKey, dayLabel } from "./time";

export function App() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(""); // 停止打字一下之後才真的送出的搜尋字
  const [tag, setTag] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    try {
      const [page, allTags] = await Promise.all([api.listEntries({ q: search, tag }), api.listTags()]);
      if (ticket !== latest.current) return; // 有更新的查詢在路上，這份結果不要了
      setEntries(page.entries);
      setNext(page.next);
      setTags(allTags);
      setError("");
    } catch (e) {
      if (ticket === latest.current) setError((e as Error).message);
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [search, tag]);

  useEffect(() => void load(), [load]);

  const loadMore = async () => {
    if (!next) return;
    setLoading(true);
    try {
      const page = await api.listEntries({ q: search, tag, before: next });
      setEntries((current) => [...current, ...page.entries]);
      setNext(page.next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // 依日期分組，同一天的卡片放在同一個標題下
  const days = useMemo(() => {
    const groups: { key: string; label: string; items: Entry[] }[] = [];
    for (const entry of entries) {
      const key = dayKey(entry.occurred_at);
      const last = groups[groups.length - 1];
      if (last?.key === key) last.items.push(entry);
      else groups.push({ key, label: dayLabel(entry.occurred_at), items: [entry] });
    }
    return groups;
  }, [entries]);

  const filtering = Boolean(search || tag);
  const closeZoom = useCallback(() => setZoomed(null), []);

  return (
    <div class="page">
      <header class="top">
        <h1>
          <span class="leaf" aria-hidden="true" />
          隨手記
        </h1>
        <input
          type="search"
          class="search"
          placeholder="搜尋內容或標籤"
          aria-label="搜尋"
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </header>

      <Composer
        knownTags={tags}
        onSave={async (input) => {
          await api.createEntry(input);
          await load();
        }}
      />

      {tags.length > 0 && (
        <nav class="tag-bar" aria-label="依標籤篩選">
          {tags.map((t) => (
            <button
              type="button"
              key={t.name}
              class={`tag${t.name === tag ? " selected" : ""}`}
              aria-pressed={t.name === tag}
              onClick={() => setTag(t.name === tag ? "" : t.name)}
            >
              {t.name}
              <small>{t.count}</small>
            </button>
          ))}
        </nav>
      )}

      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}

      <main>
        {days.map((day) => (
          <section key={day.key} class="day">
            <h2>{day.label}</h2>
            {day.items.map((entry) =>
              editing === entry.id ? (
                <Composer
                  key={entry.id}
                  entry={entry}
                  knownTags={tags}
                  onCancel={() => setEditing(null)}
                  onSave={async (input) => {
                    await api.updateEntry(entry.id, input);
                    setEditing(null);
                    await load();
                  }}
                />
              ) : (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  onEdit={() => setEditing(entry.id)}
                  onTag={(name) => {
                    setTag(name);
                    window.scrollTo({ top: 0 });
                  }}
                  onZoom={setZoomed}
                  onDelete={async () => {
                    try {
                      await api.deleteEntry(entry.id);
                      await load();
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                />
              ),
            )}
          </section>
        ))}

        {!loading && entries.length === 0 && !error && (
          <p class="empty">{filtering ? "找不到符合的筆記。" : "還沒有筆記，寫下第一則吧。"}</p>
        )}
        {next && (
          <button type="button" class="ghost more" disabled={loading} onClick={() => void loadMore()}>
            {loading ? "載入中…" : "看更早的"}
          </button>
        )}
      </main>

      <footer class="foot">
        <a href="/api/export">下載備份</a>
      </footer>

      {zoomed && <Lightbox src={zoomed} onClose={closeZoom} />}
    </div>
  );
}
