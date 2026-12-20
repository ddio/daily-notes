import { useEffect } from "preact/hooks";

/** 點圖片後的放大檢視。點任何地方或按 Esc 關閉。 */
export function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div class="lightbox" role="dialog" aria-modal="true" aria-label="放大的圖片" onClick={onClose}>
      <img src={src} alt="" />
      <button type="button" class="lightbox-close" aria-label="關閉">
        ×
      </button>
    </div>
  );
}
