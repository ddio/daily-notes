import { useMemo, useRef, useState } from "preact/hooks";
import type { TagCount } from "./api";

type Props = { value: string[]; onChange: (tags: string[]) => void; known: TagCount[] };

/** 標籤輸入框：打字時從用過的標籤裡找建議，Enter 或逗號加入。 */
export function TagInput({ value, onChange, known }: Props) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1); // -1 代表沒有選中任何建議
  const input = useRef<HTMLInputElement>(null);

  const suggestions = useMemo(() => {
    const taken = new Set(value.map((t) => t.toLowerCase()));
    const needle = text.trim().replace(/^#+/, "").toLowerCase();
    return known
      .filter((t) => !taken.has(t.name.toLowerCase()) && t.name.toLowerCase().includes(needle))
      .slice(0, 6);
  }, [known, value, text]);

  const add = (raw: string) => {
    const name = raw.replace(/^#+/, "").replace(/\s+/g, " ").trim();
    if (name && !value.some((t) => t.toLowerCase() === name.toLowerCase())) onChange([...value, name]);
    setText("");
    setActive(-1);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // 注音、倉頡選字中的 Enter 不算送出
    if (e.isComposing) return;
    const picked = open && active >= 0 ? suggestions[active] : undefined;
    const typed = text.trim();

    if (e.key === "Enter") {
      if (!picked && !typed) return;
      e.preventDefault();
      add(picked ? picked.name : text);
    } else if (e.key === "," || e.key === "，") {
      e.preventDefault();
      if (typed) add(text);
    } else if (e.key === "Tab" && typed && open && suggestions.length) {
      // Tab 補成第一個（或選中的）建議
      e.preventDefault();
      add((picked ?? suggestions[0]).name);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    } else if (e.key === "ArrowDown" && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((active + 1) % suggestions.length);
    } else if (e.key === "ArrowUp" && suggestions.length) {
      e.preventDefault();
      setActive(active <= 0 ? suggestions.length - 1 : active - 1);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div class="tag-input" onClick={() => input.current?.focus()}>
      {value.map((tag) => (
        <span class="tag tag-editable" key={tag}>
          {tag}
          <button type="button" aria-label={`移除標籤 ${tag}`} onClick={() => onChange(value.filter((t) => t !== tag))}>
            ×
          </button>
        </span>
      ))}
      <input
        ref={input}
        value={text}
        placeholder={value.length ? "" : "標籤"}
        aria-label="新增標籤"
        autocomplete="off"
        onInput={(e) => {
          setText(e.currentTarget.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          // 點別的地方時，把打到一半的字也收成標籤
          if (text.trim()) add(text);
          setOpen(false);
        }}
        onKeyDown={onKeyDown}
      />
      {open && suggestions.length > 0 && (
        <ul class="tag-suggestions" role="listbox">
          {suggestions.map((s, i) => (
            <li
              key={s.name}
              role="option"
              aria-selected={i === active}
              class={i === active ? "active" : ""}
              // mousedown 而不是 click：要搶在輸入框 blur 之前
              onMouseDown={(e) => {
                e.preventDefault();
                add(s.name);
              }}
            >
              <span>{s.name}</span>
              <small>{s.count}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
