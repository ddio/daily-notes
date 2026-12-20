import { useEffect, useRef, useState } from "preact/hooks";
import type { Entry, EntryInput, TagCount } from "./api";
import { uploadPhoto } from "./api";
import { shrinkPhoto } from "./photo";
import { RichEditor } from "./RichEditor";
import type { RichEditorHandle } from "./RichEditor";
import { TagInput } from "./TagInput";
import { toLocalInput } from "./time";

type Props = {
  entry?: Entry; // 有給就是編輯既有筆記
  knownTags: TagCount[];
  active: boolean; // 對話框目前是否開著；新筆記的表單關掉後仍保留草稿
  onSave: (input: EntryInput) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => Promise<void>;
  onDraft?: (hasDraft: boolean) => void;
};

/** 寫筆記與改筆記共用的表單。 */
export function Composer({ entry, knownTags, active, onSave, onCancel, onDelete, onDraft }: Props) {
  const [body, setBody] = useState(entry?.body ?? "");
  const [tags, setTags] = useState<string[]>(entry?.tags ?? []);
  const [when, setWhen] = useState(() => toLocalInput(entry ? new Date(entry.occurred_at) : new Date()));
  // 新筆記沒動過時間欄位的話，存檔時用當下的時間，而不是打開頁面的時間
  const [whenTouched, setWhenTouched] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const editor = useRef<RichEditorHandle>(null);
  const filePicker = useRef<HTMLInputElement>(null);

  // 每次打開都把游標放到內文最後
  useEffect(() => {
    if (!active) return;
    editor.current?.focus();
    setConfirmingDelete(false);
  }, [active]);

  useEffect(() => onDraft?.(Boolean(body.trim())), [body]);

  // 沒動過時間的新筆記，欄位每分鐘跟著現在時間走
  useEffect(() => {
    if (entry || whenTouched || !active) return;
    setWhen(toLocalInput(new Date()));
    const timer = setInterval(() => setWhen(toLocalInput(new Date())), 30_000);
    return () => clearInterval(timer);
  }, [entry, whenTouched, active]);

  const addPhotos = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    setError("");
    setUploading((n) => n + images.length);
    for (const file of images) {
      try {
        const { url } = await uploadPhoto(await shrinkPhoto(file));
        editor.current?.insertImage(url);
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
        editor.current?.setMarkdown("");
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
      <RichEditor
        ref={editor}
        initial={body}
        placeholder="寫點什麼…（可以直接貼上或拖進照片）"
        onChange={setBody}
        onSubmit={() => void submit()}
        onFiles={(files) => void addPhotos(files)}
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
        {onDelete &&
          (confirmingDelete ? (
            <button
              type="button"
              class="ghost danger"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onDelete();
                } catch (e) {
                  setError((e as Error).message);
                  setSaving(false);
                }
              }}
            >
              確定刪除
            </button>
          ) : (
            <button type="button" class="ghost" onClick={() => setConfirmingDelete(true)}>
              刪除
            </button>
          ))}
        <button type="button" class="ghost" onClick={onCancel}>
          {entry ? "取消" : "關閉"}
        </button>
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
