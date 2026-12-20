import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Entry } from "./api";
import { renderMarkdown } from "./markdown";
import { whenLabel } from "./time";

type Props = {
  entry: Entry;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onTag: (tag: string) => void;
  onZoom: (src: string) => void;
};

export function EntryCard({ entry, onEdit, onDelete, onTag, onZoom }: Props) {
  const html = useMemo(() => renderMarkdown(entry.body), [entry.body]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // 太長的筆記先收起來，卡片牆才不會被一篇長文撐開
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const prose = useRef<HTMLDivElement>(null);

  const measure = () => {
    const el = prose.current;
    if (el && !expanded) setOverflowing(el.scrollHeight > el.clientHeight + 4);
  };
  useEffect(measure, [html, expanded]);

  return (
    <article class="card entry">
      <header>
        <time dateTime={entry.occurred_at}>{whenLabel(entry.occurred_at)}</time>
        <span class="spacer" />
        {confirming ? (
          <>
            <button
              type="button"
              class="link danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onDelete().finally(() => setBusy(false));
              }}
            >
              確定刪除
            </button>
            <button type="button" class="link" onClick={() => setConfirming(false)}>
              取消
            </button>
          </>
        ) : (
          <span class="entry-actions">
            <button type="button" class="link" onClick={onEdit}>
              編輯
            </button>
            <button type="button" class="link" onClick={() => setConfirming(true)}>
              刪除
            </button>
          </span>
        )}
      </header>
      <div
        ref={prose}
        class={`prose${expanded ? "" : " clamped"}${overflowing && !expanded ? " faded" : ""}`}
        dangerouslySetInnerHTML={{ __html: html }}
        // 圖片載入後高度會變，要重新量一次
        onLoadCapture={measure}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.tagName === "IMG") onZoom((target as HTMLImageElement).currentSrc || (target as HTMLImageElement).src);
        }}
      />
      {(overflowing || expanded) && (
        <button type="button" class="link expand" onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起" : "顯示全部"}
        </button>
      )}
      {entry.tags.length > 0 && (
        <footer>
          {entry.tags.map((tag) => (
            <button type="button" class="tag" key={tag} onClick={() => onTag(tag)}>
              {tag}
            </button>
          ))}
        </footer>
      )}
    </article>
  );
}
