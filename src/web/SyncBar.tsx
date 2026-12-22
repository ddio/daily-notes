import type { SyncStatus } from "./store";
import { sync } from "./store";

/** 同步狀態：一切正常時不顯示，離線、有東西還沒送出、要重新登入時才出現。 */
export function SyncBar({ status }: { status: SyncStatus }) {
  const waiting = status.pending > 0 ? `${status.pending} 筆改動還沒同步` : "";
  let text = "";
  let tone = "";
  if (status.needLogin) {
    text = ["登入過期了，目前看到的是這台裝置上的內容", waiting].filter(Boolean).join("，");
    tone = "warn";
  } else if (!status.online) {
    text = ["離線中", waiting || "可以照常看和寫，連上網路後自動同步"].join("，");
    tone = "offline";
  } else if (status.error) {
    text = `同步失敗：${status.error}`;
    tone = "warn";
  } else if (status.failed > 0) {
    text = `有 ${status.failed} 筆改動伺服器不收，內容還留在這台裝置上`;
    tone = "warn";
  } else if (status.pending > 0) {
    text = status.syncing ? "同步中…" : waiting;
  }
  if (!text) return null;

  return (
    <p class={`sync-bar ${tone}`} role="status">
      {text}
      {status.needLogin ? (
        // 重新載入會經過登入頁，登入完回到這裡
        <button type="button" class="link" onClick={() => location.reload()}>
          重新登入
        </button>
      ) : (
        !status.syncing &&
        tone && (
          <button type="button" class="link" onClick={() => void sync()}>
            再試一次
          </button>
        )
      )}
    </p>
  );
}
