import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "preact/hooks";
import { forwardRef } from "preact/compat";
import type { Entry, EntryInput, Revision, TagCount } from "./api";
import { NetworkError, listRevisions, restoreRevision } from "./api";
import { addPhoto, adopt, sync } from "./store";
import { renderMarkdown } from "./markdown";
import { shrinkPhoto } from "./photo";
import { RichEditor } from "./RichEditor";
import type { RichEditorHandle } from "./RichEditor";
import { TagInput } from "./TagInput";
import { toLocalInput, whenLabel } from "./time";

export type ComposerHandle = {
  /** 使用者想離開對話框（點外面、按 Esc）。既有筆記有改動就先存檔再關。 */
  requestClose: () => void;
};

type Props = {
  entry?: Entry; // 有給就是編輯既有筆記
  knownTags: TagCount[];
  active: boolean; // 對話框目前是否開著；新筆記的表單關掉後仍保留草稿
  onSave: (input: EntryInput) => Promise<void>; // 只負責寫入，不關對話框
  onClose: () => void;
  onDelete?: () => Promise<void>;
  onDraft?: (hasDraft: boolean) => void;
};

/** 寫筆記與改筆記共用的表單。 */
export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { entry, knownTags, active, onSave, onClose, onDelete, onDraft },
  ref,
) {
  const [body, setBody] = useState(entry?.body ?? "");
  const [tags, setTags] = useState<string[]>(entry?.tags ?? []);
  const [when, setWhen] = useState(() => toLocalInput(entry ? new Date(entry.occurred_at) : new Date()));
  // 沒動過時間欄位的話：新筆記用存檔當下的時間，既有筆記保留原本的時間（欄位只到分鐘，不要把秒數洗掉）
  const [whenTouched, setWhenTouched] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const editor = useRef<RichEditorHandle>(null);
  const filePicker = useRef<HTMLInputElement>(null);

  // 上次存檔時的樣子，用來判斷有沒有改動（只有既有筆記用得到）
  const saved = useRef({
    body: entry?.body ?? "",
    tags: entry?.tags ?? [],
    occurred_at: entry?.occurred_at ?? "",
  });
  const occurredAt = () => (whenTouched ? new Date(when).toISOString() : saved.current.occurred_at);
  const isDirty = () =>
    Boolean(entry) &&
    (body !== saved.current.body ||
      tags.join("\n") !== saved.current.tags.join("\n") ||
      occurredAt() !== saved.current.occurred_at);

  // 舊版本
  const [revisions, setRevisions] = useState<Revision[] | null>(null); // null = 面板沒開
  const [previewing, setPreviewing] = useState<Revision | null>(null);
  const previewHtml = useMemo(() => (previewing ? renderMarkdown(previewing.body) : ""), [previewing]);

  // 寫新筆記：打開就把游標放到內文最後。看既有筆記：先不給游標，點了內文或其他欄位才開始編輯，
  // 手機才不會一打開就跳出鍵盤把內容擋住
  useEffect(() => {
    if (!active) return;
    if (!entry) editor.current?.focus();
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
        const url = await addPhoto(await shrinkPhoto(file));
        editor.current?.insertImage(url);
      } catch (e) {
        setError(`「${file.name}」上傳失敗：${(e as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  /** 寫入。成功回傳 true；失敗時把錯誤顯示在表單上並回傳 false。 */
  const save = async (): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setError("");
    try {
      if (entry) {
        const next = { body, tags, occurred_at: occurredAt() };
        await onSave(next);
        saved.current = next;
      } else {
        await onSave({ body, tags, occurred_at: whenTouched ? new Date(when).toISOString() : null });
        setBody("");
        editor.current?.setMarkdown("");
        setTags([]);
        setWhenTouched(false);
        setWhen(toLocalInput(new Date()));
      }
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // 新筆記：按「記下來」才存。既有筆記：離開就存，有改動才寫入。
  const submitNew = async () => {
    if (!body.trim() || uploading) return;
    if (await save()) onClose();
  };

  const leave = async () => {
    if (!entry || !isDirty()) return onClose();
    if (uploading || saving) return; // 照片還在傳，先別關，免得漏掉
    if (!body.trim()) {
      // 清空的筆記存不了；要整篇拿掉請用「刪除」
      setError("內容是空的，沒有存檔。要拿掉這則筆記請按「刪除」，或按「放棄修改」離開。");
      return;
    }
    if (await save()) onClose();
  };

  // 這些函式每次重畫都不同，外面永遠要呼叫到最新的那一份
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useImperativeHandle(ref, () => ({ requestClose: () => void leaveRef.current() }), []);

  // 切到別的分頁或視窗縮小時也先存一次，但不關對話框
  const quietSave = useRef(() => {});
  quietSave.current = () => {
    if (entry && isDirty() && body.trim() && !uploading) void save();
  };
  useEffect(() => {
    if (!entry) return;
    const onHide = () => document.visibilityState === "hidden" && quietSave.current();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [entry]);

  const toggleRevisions = async () => {
    if (!entry) return;
    if (revisions) {
      setRevisions(null);
      setPreviewing(null);
      return;
    }
    setError("");
    try {
      // 還沒存的改動先存起來，它才會出現在版本裡，復原後也還找得回來
      if (isDirty() && body.trim() && !(await save())) return;
      // 舊版本存在伺服器上：先把這台還沒送出的改動送上去，再去拿
      await sync();
      setRevisions(await listRevisions(entry.id));
    } catch (e) {
      setError(e instanceof NetworkError ? "舊版本存在伺服器上，連上網路才看得到。" : (e as Error).message);
    }
  };

  const restore = async (revision: Revision) => {
    if (!entry || saving) return;
    setSaving(true);
    setError("");
    try {
      const restored = await restoreRevision(entry.id, revision.id);
      saved.current = { body: restored.body, tags: restored.tags, occurred_at: restored.occurred_at };
      setBody(restored.body);
      editor.current?.setMarkdown(restored.body);
      setTags(restored.tags);
      setWhen(toLocalInput(new Date(restored.occurred_at)));
      setWhenTouched(false);
      setPreviewing(null);
      setRevisions(await listRevisions(entry.id));
      await adopt(restored);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section class="card composer" aria-label={entry ? "編輯筆記" : "寫新筆記"}>
      <RichEditor
        ref={editor}
        initial={body}
        placeholder="寫點什麼…（可以直接貼上或拖進照片）"
        onChange={setBody}
        onSubmit={() => void (entry ? leave() : submitNew())}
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
        {entry && (
          <button type="button" class="ghost" aria-expanded={revisions !== null} onClick={() => void toggleRevisions()}>
            舊版本
          </button>
        )}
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
        {entry ? (
          <button type="button" class="primary" disabled={saving || uploading > 0} onClick={() => void leave()}>
            {saving ? "儲存中…" : "完成"}
          </button>
        ) : (
          <>
            <button type="button" class="ghost" onClick={onClose}>
              關閉
            </button>
            <button
              type="button"
              class="primary"
              disabled={!body.trim() || saving || uploading > 0}
              onClick={() => void submitNew()}
            >
              {saving ? "儲存中…" : "記下來"}
            </button>
          </>
        )}
      </div>

      {entry && <p class="hint">離開這個視窗時會自動存檔；每則筆記保留最近三次改動前的樣子。</p>}

      {error && (
        <p class="error" role="alert">
          {error}{" "}
          {entry && !body.trim() && (
            <button type="button" class="link" onClick={onClose}>
              放棄修改
            </button>
          )}
        </p>
      )}

      {revisions && (
        <div class="revisions">
          {revisions.length === 0 ? (
            <p class="hint">這則筆記還沒有改過，沒有舊版本。</p>
          ) : (
            <ul>
              {revisions.map((revision) => (
                <li key={revision.id}>
                  <button
                    type="button"
                    class={`revision${previewing?.id === revision.id ? " selected" : ""}`}
                    aria-pressed={previewing?.id === revision.id}
                    onClick={() => setPreviewing(previewing?.id === revision.id ? null : revision)}
                  >
                    {whenLabel(revision.saved_at, true)} 存的版本
                  </button>
                </li>
              ))}
            </ul>
          )}
          {previewing && (
            <div class="revision-preview">
              <div class="prose" dangerouslySetInnerHTML={{ __html: previewHtml }} />
              <p class="hint">
                發生時間：{whenLabel(previewing.occurred_at)}
                {previewing.tags.length > 0 && `　標籤：${previewing.tags.join("、")}`}
              </p>
              <button type="button" class="primary" disabled={saving} onClick={() => void restore(previewing)}>
                復原成這個版本
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
});
