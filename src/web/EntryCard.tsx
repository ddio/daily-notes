import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Entry } from "./api";
import { renderMarkdown } from "./markdown";
import { whenLabel } from "./time";

type Props = {
  entry: Entry;
  onOpen: () => void;
  onTag: (tag: string) => void;
  onZoom: (src: string) => void;
};

const hasSelection = () => {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString());
};

/** 卡片牆上的一則筆記。點卡片開啟編輯；點圖片放大、點標籤篩選、選取文字都不算。 */
export function EntryCard({ entry, onOpen, onTag, onZoom }: Props) {
  const html = useMemo(() => renderMarkdown(entry.body), [entry.body]);
  // 太長的筆記先收起來，卡片牆才不會被一篇長文撐開
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const prose = useRef<HTMLDivElement>(null);
  // 按下滑鼠當下是否已有選取：有的話這次點擊只是用來取消選取，不開編輯
  const selectingOnPress = useRef(false);

  const measure = () => {
    const el = prose.current;
    if (el && !expanded) setOverflowing(el.scrollHeight > el.clientHeight + 4);
  };
  useEffect(measure, [html, expanded]);

  return (
    <article
      class="card entry"
      tabIndex={0}
      aria-label={`筆記，${whenLabel(entry.occurred_at)}，按 Enter 編輯`}
      onMouseDown={() => (selectingOnPress.current = hasSelection())}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName === "IMG") {
          onZoom((target as HTMLImageElement).currentSrc || (target as HTMLImageElement).src);
          return;
        }
        if (target.closest("a, button")) return;
        // 拖曳選字放開時也會觸發 click，這時不要開編輯
        if (selectingOnPress.current || hasSelection()) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onOpen();
      }}
    >
      <header>
        <time dateTime={entry.occurred_at}>{whenLabel(entry.occurred_at)}</time>
      </header>
      <div
        ref={prose}
        class={`prose${expanded ? "" : " clamped"}${overflowing && !expanded ? " faded" : ""}`}
        dangerouslySetInnerHTML={{ __html: html }}
        // 圖片載入後高度會變，要重新量一次
        onLoadCapture={measure}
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
