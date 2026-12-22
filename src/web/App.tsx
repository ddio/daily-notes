import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Entry } from "./api";
import { Composer } from "./Composer";
import type { ComposerHandle } from "./Composer";
import { EntryCard } from "./EntryCard";
import { Lightbox } from "./Lightbox";
import { filterEntries, tagCounts } from "./query";
import { clearDevice, getEntry, removeEntry, saveEntry, useStore } from "./store";
import { SyncBar } from "./SyncBar";

/** 一次先畫這麼多張卡片，其餘按「看更早的」再畫 */
const PAGE = 60;

export function App() {
  // 筆記都在這台裝置上，搜尋與篩選直接在本機做，離線時也一樣
  const { entries: all, status } = useStore();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(""); // 停止打字一下之後才真的套用的搜尋字
  const [tag, setTag] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<string | null>(null); // 筆記 id，或 "new" 代表寫新的
  const [hasDraft, setHasDraft] = useState(false);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => setShown(PAGE), [search, tag]);

  const tags = useMemo(() => tagCounts(all), [all]);
  const matched = useMemo(() => filterEntries(all, search, tag), [all, search, tag]);
  const entries = useMemo(() => matched.slice(0, shown), [matched, shown]);

  // 卡片牆：依寬度決定欄數，再把筆記輪流發到各欄，閱讀順序才會是由左到右、由新到舊
  const wall = useRef<HTMLElement>(null);
  const [columnCount, setColumnCount] = useState(1);
  useEffect(() => {
    const el = wall.current;
    if (!el) return;
    const update = () => setColumnCount(Math.max(1, Math.min(7, Math.floor((el.clientWidth + 14) / 264))));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const columns = useMemo(() => {
    const cols: Entry[][] = Array.from({ length: columnCount }, () => []);
    entries.forEach((entry, i) => cols[i % columnCount].push(entry));
    return cols;
  }, [entries, columnCount]);

  // 直接跟本機資料要，不看篩選結果：編輯中的筆記就算不再符合搜尋條件，對話框也不會突然消失
  const editingEntry = editing && editing !== "new" ? getEntry(editing) : undefined;
  const closeEditor = useCallback(() => setEditing(null), []);
  // 點對話框外面或按 Esc 時交給表單決定：既有筆記會先自動存檔
  const composer = useRef<ComposerHandle>(null);
  const newComposer = useRef<ComposerHandle>(null);
  const leaveEditor = () => (editing === "new" ? newComposer : composer).current?.requestClose();

  // Esc 關閉編輯；放大圖片時由圖片檢視自己處理。在別處按 n 直接開始寫新筆記。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || zoomed) return;
      if (e.key === "Escape" && editing) {
        leaveEditor();
      } else if (e.key === "n" && !editing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const el = e.target as HTMLElement;
        if (el.closest("input, textarea, [contenteditable]")) return;
        e.preventDefault();
        setEditing("new");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing, zoomed]);

  const filtering = Boolean(search || tag);
  const closeZoom = useCallback(() => setZoomed(null), []);

  return (
    <div class="page">
      <header class="top">
        <div class="top-inner">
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
        </div>
      </header>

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

      <SyncBar status={status} />

      <main ref={wall}>
        <div class="wall">
          {columns.map((items, i) => (
            <div class="wall-column" key={i}>
              {i === 0 && (
                // 新筆記的入口就是卡片牆的第一張卡片
                <button type="button" class="card new-card" onClick={() => setEditing("new")}>
                  <span class="plus" aria-hidden="true">
                    +
                  </span>
                  {hasDraft ? "繼續寫草稿…" : "寫點什麼…"}
                </button>
              )}
              {items.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  onOpen={() => setEditing(entry.id)}
                  onTag={(name) => {
                    setTag(name);
                    window.scrollTo({ top: 0 });
                  }}
                  onZoom={setZoomed}
                />
              ))}
            </div>
          ))}
        </div>

        {status.loaded && !status.syncing && entries.length === 0 && (
          <p class="empty">{filtering ? "找不到符合的筆記。" : "還沒有筆記，寫下第一則吧。"}</p>
        )}
        {matched.length > shown && (
          <button type="button" class="ghost more" onClick={() => setShown((n) => n + PAGE)}>
            看更早的
          </button>
        )}
      </main>

      <footer class="foot">
        <a href="/api/export">下載備份</a>
        {confirmingClear ? (
          <>
            <button type="button" class="link danger" onClick={() => void clearDevice()}>
              {status.pending + status.failed > 0
                ? `確定清除（還沒同步的 ${status.pending + status.failed} 筆會不見）`
                : "確定清除"}
            </button>
            <button type="button" class="link" onClick={() => setConfirmingClear(false)}>
              取消
            </button>
          </>
        ) : (
          <button type="button" class="link" onClick={() => setConfirmingClear(true)}>
            清除這台裝置上的資料
          </button>
        )}
      </footer>

      {/* 新筆記的表單一直留著，只是關掉時藏起來，寫到一半關掉也不會掉字 */}
      <div class="modal" hidden={editing !== "new"} onMouseDown={(e) => e.target === e.currentTarget && leaveEditor()}>
        <Composer
          ref={newComposer}
          knownTags={tags}
          active={editing === "new"}
          onClose={closeEditor}
          onDraft={setHasDraft}
          onSave={async (input) => void (await saveEntry(null, input))}
        />
      </div>

      {editingEntry && (
        <div class="modal" onMouseDown={(e) => e.target === e.currentTarget && leaveEditor()}>
          <Composer
            ref={composer}
            key={editingEntry.id}
            entry={editingEntry}
            knownTags={tags}
            active
            onClose={closeEditor}
            onSave={async (input) => void (await saveEntry(editingEntry.id, input))}
            onDelete={async () => {
              await removeEntry(editingEntry.id);
              closeEditor();
            }}
          />
        </div>
      )}

      {zoomed && <Lightbox src={zoomed} onClose={closeZoom} />}
    </div>
  );
}
