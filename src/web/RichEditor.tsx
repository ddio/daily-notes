import { useEffect, useImperativeHandle, useRef, useState } from "preact/hooks";
import { forwardRef } from "preact/compat";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";

export type RichEditorHandle = {
  focus: () => void;
  insertImage: (src: string) => void;
  setMarkdown: (markdown: string) => void;
};

type Props = {
  initial: string;
  placeholder: string;
  onChange: (markdown: string) => void;
  onSubmit: () => void;
  onFiles: (files: File[]) => void;
};

const imagesIn = (list: FileList | undefined | null) => [...(list ?? [])].filter((f) => f.type.startsWith("image/"));

/**
 * 所見即所得的編輯器。畫面上直接看到粗體、清單和圖片，存下來的仍是 Markdown，
 * 所以搜尋、匯出和卡片顯示都不用改。也可以照 Markdown 的習慣打（例如行首打「- 」變清單）。
 */
export const RichEditor = forwardRef<RichEditorHandle, Props>(function RichEditor(props, ref) {
  const mount = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  // 編輯器只建立一次，但回呼要永遠呼叫到最新的那一份
  const latest = useRef(props);
  latest.current = props;
  const [, redraw] = useState(0);

  useEffect(() => {
    const instance = new Editor({
      element: mount.current!,
      extensions: [
        // 底線在 Markdown 裡沒有對應寫法，關掉以免存檔後消失
        StarterKit.configure({ underline: false, link: { openOnClick: false } }),
        Image,
        Placeholder.configure({ placeholder: props.placeholder }),
        // breaks：單一換行就算換行，和卡片上的顯示方式一致
        Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
      ],
      content: props.initial,
      contentType: "markdown",
      editorProps: {
        attributes: { class: "prose", "aria-label": "筆記內容", role: "textbox", "aria-multiline": "true" },
        handleKeyDown: (_view, event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            latest.current.onSubmit();
            return true;
          }
          return false;
        },
        handlePaste: (_view, event) => {
          const files = imagesIn(event.clipboardData?.files);
          if (!files.length) return false;
          latest.current.onFiles(files);
          return true;
        },
        handleDrop: (_view, event) => {
          const files = imagesIn(event.dataTransfer?.files);
          if (!files.length) return false;
          event.preventDefault();
          latest.current.onFiles(files);
          return true;
        },
      },
      onUpdate: ({ editor }) => latest.current.onChange(editor.isEmpty ? "" : editor.getMarkdown()),
      // 游標移動時重畫工具列，按鈕才會反映目前的格式
      onSelectionUpdate: () => redraw((n) => n + 1),
    });
    editor.current = instance;
    redraw((n) => n + 1);
    return () => instance.destroy();
  }, []);

  useImperativeHandle(ref, () => ({
    focus: () => editor.current?.commands.focus("end"),
    insertImage: (src) => editor.current?.chain().focus().setImage({ src }).run(),
    setMarkdown: (markdown) => editor.current?.commands.setContent(markdown, { contentType: "markdown", emitUpdate: false }),
  }));

  const e = editor.current;
  const tools: { label: string; title: string; active: boolean; run: () => void }[] = e
    ? [
        { label: "粗", title: "粗體", active: e.isActive("bold"), run: () => e.chain().focus().toggleBold().run() },
        {
          label: "標題",
          title: "標題",
          active: e.isActive("heading"),
          run: () => e.chain().focus().toggleHeading({ level: 2 }).run(),
        },
        {
          label: "清單",
          title: "項目清單",
          active: e.isActive("bulletList"),
          run: () => e.chain().focus().toggleBulletList().run(),
        },
        {
          label: "編號",
          title: "編號清單",
          active: e.isActive("orderedList"),
          run: () => e.chain().focus().toggleOrderedList().run(),
        },
        {
          label: "引用",
          title: "引用",
          active: e.isActive("blockquote"),
          run: () => e.chain().focus().toggleBlockquote().run(),
        },
      ]
    : [];

  return (
    <div class="rich">
      <div class="rich-tools" role="toolbar" aria-label="格式">
        {tools.map((tool) => (
          <button
            type="button"
            key={tool.title}
            title={tool.title}
            aria-pressed={tool.active}
            class={tool.active ? "active" : ""}
            // mousedown 時擋掉預設行為，編輯器才不會失去游標位置
            onMouseDown={(event) => event.preventDefault()}
            onClick={tool.run}
          >
            {tool.label}
          </button>
        ))}
      </div>
      <div ref={mount} class="rich-body" />
    </div>
  );
});
