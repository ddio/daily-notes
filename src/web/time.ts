const pad = (n: number) => String(n).padStart(2, "0");

/** 轉成 <input type="datetime-local"> 要的格式（使用者所在時區）。 */
export function toLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const timeFormat = new Intl.DateTimeFormat("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });
const secondsFormat = new Intl.DateTimeFormat("zh-TW", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
const dateFormat = new Intl.DateTimeFormat("zh-TW", { month: "long", day: "numeric", weekday: "short" });
const yearFormat = new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "long", day: "numeric", weekday: "short" });

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** 卡片上的時間：今天、昨天用口語，其他顯示日期，不是今年才帶年份。 */
export function whenLabel(iso: string, withSeconds = false): string {
  const d = new Date(iso);
  const now = new Date();
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  const time = (withSeconds ? secondsFormat : timeFormat).format(d);
  if (days === 0) return `今天 ${time}`;
  if (days === 1) return `昨天 ${time}`;
  return `${(d.getFullYear() === now.getFullYear() ? dateFormat : yearFormat).format(d)} ${time}`;
}
