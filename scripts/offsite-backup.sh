#!/usr/bin/env bash
# 異地備份：把 R2 裡的照片和最新一份筆記匯出檔抓到本機資料夾。
#
# 設計給「不一定開著」的電腦：排程每小時叫一次，腳本自己判斷上次成功是不是已經超過
# 間隔天數，沒超過就什麼都不做。只會新增檔案，不會刪本機的照片，所以就算雲端那邊
# 被清空，本機這份也還在。
#
# 需要的環境變數（見 README 的「異地備份」）：
#   NOTES_BACKUP_DIR        備份要放的資料夾
#   R2_BUCKET               bucket 名稱
#   R2_ENDPOINT             https://<帳號 ID>.r2.cloudflarestorage.com
#   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY   R2 的唯讀 API 金鑰
# 選用：
#   NOTES_BACKUP_INTERVAL_DAYS   隔幾天備份一次，預設 7
#
# 用法：offsite-backup.sh [--force]    --force 不管上次什麼時候備份，現在就做
set -euo pipefail

: "${NOTES_BACKUP_DIR:?沒有設定 NOTES_BACKUP_DIR}"
: "${R2_BUCKET:?沒有設定 R2_BUCKET}"
: "${R2_ENDPOINT:?沒有設定 R2_ENDPOINT}"
: "${AWS_ACCESS_KEY_ID:?沒有設定 AWS_ACCESS_KEY_ID}"
: "${AWS_SECRET_ACCESS_KEY:?沒有設定 AWS_SECRET_ACCESS_KEY}"
interval_days="${NOTES_BACKUP_INTERVAL_DAYS:-7}"
export AWS_DEFAULT_REGION=auto

stamp="$NOTES_BACKUP_DIR/.last-backup"
if [[ "${1:-}" != "--force" && -f "$stamp" ]]; then
  age_days=$(( ( $(date +%s) - $(stat -c %Y "$stamp") ) / 86400 ))
  if (( age_days < interval_days )); then
    echo "上次備份是 ${age_days} 天前，還不到 ${interval_days} 天，這次不做。"
    exit 0
  fi
fi

# 沒有網路就安靜結束，下次排程再試
if ! curl -s -m 15 -o /dev/null "$R2_ENDPOINT"; then
  echo "連不上 R2，可能還沒有網路，下次再試。"
  exit 0
fi

s3() { aws --endpoint-url "$R2_ENDPOINT" "$@"; }

mkdir -p "$NOTES_BACKUP_DIR/photos"

echo "下載照片…"
s3 s3 sync "s3://$R2_BUCKET" "$NOTES_BACKUP_DIR/photos" --exclude 'backups/*' --only-show-errors

echo "找最新的筆記匯出檔…"
latest=$(s3 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix backups/notes- \
  --query 'sort_by(Contents || `[]`, &Key)[-1].Key' --output text)
if [[ -z "$latest" || "$latest" == "None" ]]; then
  echo "bucket 裡還沒有任何筆記匯出檔（backups/notes-*.json），這次不算備份成功。" >&2
  exit 1
fi

tmp="$NOTES_BACKUP_DIR/.notes.json.tmp"
s3 s3 cp "s3://$R2_BUCKET/$latest" "$tmp" --only-show-errors

# 檢查匯出檔讀得懂，而且裡面提到的照片本機都有，才換掉舊的那份
python3 - "$tmp" "$NOTES_BACKUP_DIR/photos" <<'PY'
import json, os, sys
path, photos = sys.argv[1], sys.argv[2]
data = json.load(open(path, encoding="utf-8"))
if data.get("format") != "notes-export":
    sys.exit("匯出檔格式不對")
missing = [p["key"] for p in data.get("photos", []) if not os.path.isfile(os.path.join(photos, p["key"]))]
if missing:
    sys.exit(f"有 {len(missing)} 張照片沒抓到，例如 {missing[0]}")
print(f"筆記 {len(data['entries'])} 則，照片 {len(data.get('photos', []))} 張，匯出時間 {data['exported_at']}")
PY

mv "$tmp" "$NOTES_BACKUP_DIR/notes.json"
printf '%s\n來源：%s\n' "$(date -Is)" "$latest" > "$stamp"
echo "備份完成：$NOTES_BACKUP_DIR"
