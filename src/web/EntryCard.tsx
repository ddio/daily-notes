import { useMemo, useState } from "preact/hooks";
import type { Entry } from "./api";
import { renderMarkdown } from "./markdown";
import { timeLabel } from "./time";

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

  return (
    <article class="card entry">
      <header>
        <time dateTime={entry.occurred_at}>{timeLabel(entry.occurred_at)}</time>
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
        class="prose"
        dangerouslySetInnerHTML={{ __html: html }}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.tagName === "IMG") onZoom((target as HTMLImageElement).currentSrc || (target as HTMLImageElement).src);
        }}
      />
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
