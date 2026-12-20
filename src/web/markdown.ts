import { marked } from "marked";
import DOMPurify from "dompurify";

// 連結一律開新分頁，且不把來源頁資訊帶過去
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
  if (node.tagName === "IMG") {
    node.setAttribute("loading", "lazy");
  }
});

/** Markdown 轉成可以安全放進頁面的 HTML。單一換行視為換行，貼近隨手寫的習慣。 */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source, { gfm: true, breaks: true, async: false });
  return DOMPurify.sanitize(html);
}
