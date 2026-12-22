import { render } from "preact";
import { App } from "./App";
import "./style.css";
import { start } from "./store";

render(<App />, document.getElementById("app")!);

void start();

// 離線用的背景程式：快取頁面本身與看過的照片。開發模式不裝，免得改了程式卻一直看到舊的。
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
