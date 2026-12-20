import { useEffect, useRef, useState } from "preact/hooks";
import type { Entry, EntryInput, TagCount } from "./api";
import { uploadPhoto } from "./api";
import { shrinkPhoto } from "./photo";
import { TagInput } from "./TagInput";
import { toLocalInput } from "./time";

type Props = {
  entry?: Entry; // 有給就是編輯既有筆記
  knownTags: TagCount[];
  onSave: (input: EntryInput) => Promise<void>;
  onCancel?: () => void;
};

/** 寫筆記與改筆記共用的表單。 */
export function Composer({ entry, knownTags, onSave, onCancel }: Props) {
  const [body, setBody] = useState(entry?.body ?? "");
  const [tags, setTags] = useState<string[]>(entry?.tags ?? []);
  const [when, setWhen] = useState(() => toLocalInput(entry ? new Date(entry.occurred_at) : new Date()));
  // 新筆記沒動過時間欄位的話，存檔時用當下的時間，而不是打開頁面的時間
  const [whenTouched, setWhenTouched] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);

  // 文字框跟著內容長高
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [body]);

  useEffect(() => {
    if (!entry) return;
    textarea.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel?.();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [entry]);

  // 沒動過時間的新筆記，欄位每分鐘跟著現在時間走
  useEffect(() => {
    if (entry || whenTouched) return;
    const timer = setInterval(() => setWhen(toLocalInput(new Date())), 30_000);
    return () => clearInterval(timer);
  }, [entry, whenTouched]);

  const insertAtCursor = (snippet: string) => {
    const el = textarea.current;
    setBody((current) => {
      const start = el?.selectionStart ?? current.length;
      const end = el?.selectionEnd ?? current.length;
      const before = current.slice(0, start);
      const after = current.slice(end);
      // 圖片自己一行，前後留空行，Markdown 才會當成獨立段落
      const lead = before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : "";
      const trail = after.startsWith("\n") ? "" : "\n";
      const next = before + lead + snippet + trail + after;
      const cursor = (before + lead + snippet + trail).length;
      requestAnimationFrame(() => el?.setSelectionRange(cursor, cursor));
      return next;
    });
  };

  const addPhotos = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    setError("");
    setUploading((n) => n + images.length);
    for (const file of images) {
      try {
        const { url } = await uploadPhoto(await shrinkPhoto(file));
        insertAtCursor(`![](${url})`);
      } catch (e) {
        setError(`「${file.name}」上傳失敗：${(e as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const submit = async () => {
    if (!body.trim() || saving || uploading) return;
    setSaving(true);
    setError("");
    try {
      const useNow = !entry && !whenTouched;
      await onSave({ body, tags, occurred_at: useNow ? null : new Date(when).toISOString() });
      if (!entry) {
        setBody("");
        setTags([]);
        setWhenTouched(false);
        setWhen(toLocalInput(new Date()));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section class={`card composer${entry ? " editing" : ""}`} aria-label={entry ? "編輯筆記" : "寫新筆記"}>
      <textarea
        ref={textarea}
        value={body}
        rows={entry ? 3 : 2}
        placeholder="寫點什麼…（支援 Markdown，可以直接貼上或拖進照片）"
        aria-label="筆記內容"
        onInput={(e) => setBody(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
          }
        }}
        onPaste={(e) => {
          const files = [...(e.clipboardData?.files ?? [])];
          if (files.some((f) => f.type.startsWith("image/"))) {
            e.preventDefault();
            void addPhotos(files);
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const files = [...(e.dataTransfer?.files ?? [])];
          if (files.length) {
            e.preventDefault();
            void addPhotos(files);
          }
        }}
      />

      <TagInput value={tags} onChange={setTags} known={knownTags} />

      <div class="composer-bar">
        <input
          type="datetime-local"
          class="when"
          value={when}
          aria-label="發生時間"
          onInput={(e) => {
            setWhen(e.currentTarget.value);
            setWhenTouched(true);
          }}
        />
        {!entry && whenTouched && (
          <button
            type="button"
            class="link"
            onClick={() => {
              setWhenTouched(false);
              setWhen(toLocalInput(new Date()));
            }}
          >
            改回現在
          </button>
        )}
        <span class="spacer" />
        <input
          ref={filePicker}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void addPhotos([...(e.currentTarget.files ?? [])]);
            e.currentTarget.value = "";
          }}
        />
        <button type="button" class="ghost" onClick={() => filePicker.current?.click()}>
          {uploading ? `上傳中（${uploading}）…` : "加照片"}
        </button>
        {onCancel && (
          <button type="button" class="ghost" onClick={onCancel}>
            取消
          </button>
        )}
        <button type="button" class="primary" disabled={!body.trim() || saving || uploading > 0} onClick={() => void submit()}>
          {saving ? "儲存中…" : entry ? "儲存" : "記下來"}
        </button>
      </div>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
