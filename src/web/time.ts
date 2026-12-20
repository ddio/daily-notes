const pad = (n: number) => String(n).padStart(2, "0");

/** 轉成 <input type="datetime-local"> 要的格式（使用者所在時區）。 */
export function toLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const dayFormat = new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
const timeFormat = new Intl.DateTimeFormat("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });

/** 同一天的筆記會有相同的 key，用來分組。 */
export const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      86_400_000,
  );
  const label = dayFormat.format(d);
  if (diff === 0) return `今天 · ${label}`;
  if (diff === 1) return `昨天 · ${label}`;
  return label;
}

export const timeLabel = (iso: string) => timeFormat.format(new Date(iso));
