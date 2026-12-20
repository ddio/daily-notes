# 隨手記

自己用的筆記與日記。隨手寫幾句、貼幾張照片、加上標籤，之後用搜尋或標籤找回來。

- 每篇筆記有發生時間，預設是寫下的當下，也可以改成其他日期
- 編輯時所見即所得，照片直接出現在內文裡，點了放大；存下來的是 Markdown
- 改既有筆記時，離開編輯視窗就自動存檔；每則保留最近三次改動前的樣子，可以預覽、復原
- 標籤輸入時會從用過的標籤裡給建議
- 全文搜尋（支援中文）與標籤篩選可以一起用
- 只有自己能看：用 email 收驗證碼登入，不綁 Google 或其他帳號

## 架構

整個站是一個 Cloudflare Worker，沒有主機要維護。

| 部分 | 用什麼 | 位置 |
|---|---|---|
| API | Workers + [Hono](https://hono.dev) | `src/worker/` |
| 資料庫 | D1（SQLite），搜尋用 FTS5 trigram | `migrations/` |
| 照片 | R2，檔名是內容的 SHA-256 | `src/worker/photos.ts` |
| 介面 | Preact + Vite，建置後由同一個 Worker 提供 | `src/web/` |
| 登入 | Cloudflare Access（email 一次性驗證碼） | `src/worker/auth.ts` |

登入由 Cloudflare Access 在最前面擋，Worker 自己再驗一次 Access 簽發的 JWT，並確認 email 是 `OWNER_EMAIL`。
三個登入相關的設定只要有一個沒填，所有請求都會被拒絕。

## 本機開發

需要 Node.js 22 以上。

```sh
npm install
cp .dev.vars.example .dev.vars   # 本機略過登入，只在 localhost 有效
npm run migrate:local            # 建立本機資料庫
npm run dev                      # http://localhost:8787
```

改介面時可以另外開 `npm run dev:web`（有熱更新，API 會轉給 8787）。

```sh
npm test            # 單元測試
npm run typecheck   # 型別檢查
```

## 部署

1. 建立資源，把 `d1 create` 印出的 `database_id` 填進 `wrangler.jsonc`：

   ```sh
   npx wrangler d1 create notes
   npx wrangler r2 bucket create notes-photos
   npm run migrate:remote
   ```

2. 在 Cloudflare Zero Trust 建立一個 Access 應用程式（Self-hosted），網域填這個站的網址，
   政策設成只允許你的 email，登入方式選 One-time PIN。

3. 把 Access 的資訊填進 `wrangler.jsonc` 的 `vars`：

   | 變數 | 內容 |
   |---|---|
   | `ACCESS_TEAM_DOMAIN` | 你的團隊網域，例如 `example.cloudflareaccess.com` |
   | `ACCESS_AUD` | Access 應用程式的 Application Audience (AUD) Tag |
   | `OWNER_EMAIL` | 允許登入的 email |

4. 在 `wrangler.jsonc` 加上自訂網域的 `routes`，然後 `npm run deploy`。

不想把自己的網域、資料庫 ID 和 email 放進版控的話，把 `wrangler.jsonc` 複製成 `wrangler.local.jsonc`
（已列在 `.gitignore`）填在那裡，指令後面加 `-c wrangler.local.jsonc`：

```sh
npx wrangler d1 migrations apply notes --remote -c wrangler.local.jsonc
npx vite build && npx wrangler deploy -c wrangler.local.jsonc
```

## 備份與復原

有四層，各自防不同的事：

- **舊版本**：每則筆記保留最近三次改動前的樣子，在編輯視窗的「舊版本」裡預覽和復原。防手滑。
- **D1 Time Travel**：Cloudflare 內建，可以把資料庫還原到 30 天內的任一時間點。防程式錯誤和大範圍的誤改。
- **每週匯出**：排程每週把所有筆記匯出成一份 JSON，存在 R2 的 `backups/` 底下，不覆寫舊檔。
  介面最下方的「下載備份」可以隨時手動抓一份。
- **照片只增不改**：照片檔名是內容雜湊，上傳後不會被覆寫；刪筆記只是標記刪除，照片不會跟著消失。
  所以資料庫還原到過去任何時間點，當時引用的照片都還在。

R2 沒有時間點還原，上面幾層也都在同一個 Cloudflare 帳號裡。要防整個帳號出事，見下面的異地備份。

### 異地備份

`scripts/offsite-backup.sh` 會把 bucket 裡的照片和最新一份筆記匯出檔抓到本機資料夾
（`photos/` 和 `notes.json`）。只新增、不刪除，所以雲端被清空時本機這份不會跟著消失。

它是給不一定開著的電腦用的：排程常常叫它，它自己看上次成功是不是已經超過 7 天，沒超過就不做，
沒有網路也不算失敗。需要 `aws` CLI 和一組 R2 的唯讀 API 金鑰（Object Read only）。

設定放在 `~/.config/notes-backup/env`（權限設成 600）：

```sh
NOTES_BACKUP_DIR=/path/to/backup
R2_BUCKET=notes-photos
R2_ENDPOINT=https://<帳號 ID>.r2.cloudflarestorage.com
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

用 systemd 的使用者排程每小時叫一次（開機或睡醒後會補叫）：

```ini
# ~/.config/systemd/user/notes-backup.service
[Service]
Type=oneshot
EnvironmentFile=%h/.config/notes-backup/env
ExecStart=/path/to/repo/scripts/offsite-backup.sh

# ~/.config/systemd/user/notes-backup.timer
[Timer]
OnStartupSec=5min
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
```

```sh
systemctl --user enable --now notes-backup.timer
systemctl --user start notes-backup.service   # 立刻跑一次
journalctl --user -u notes-backup.service     # 看結果
```

從備份還原後，搜尋索引要重灌一次：`POST /api/reindex`。

## 搬家

匯出的 JSON 裡，每篇筆記的 `body` 就是 Markdown 原文，圖片連結是 `/photos/<檔名>`，
對應 R2 bucket 裡同名的檔案。有這份 JSON 加上 bucket 的內容，就能搬到任何地方。

## 已知限制

- 搜尋三個字以上走索引，一兩個字會逐筆比對；個人用量下沒有差別。
- `wrangler d1 export` 不支援含全文索引的資料庫，所以備份走的是上面的 JSON 匯出。
