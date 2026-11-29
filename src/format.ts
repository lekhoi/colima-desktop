// Small helpers for turning raw numbers into readable text.

/** 1536 -> "1.5 KB". Uses 1024-based units like Docker does. */
export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Unix seconds (or a Date) -> "3 days ago". */
export function timeAgo(when: number | Date): string {
  const ms = when instanceof Date ? when.getTime() : when * 1000;
  const seconds = Math.round((Date.now() - ms) / 1000);
  const steps: [number, string][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [30, "day"],
    [12, "month"],
    [Infinity, "year"],
  ];
  let value = seconds;
  for (const [size, unit] of steps) {
    if (Math.abs(value) < size) {
      const n = Math.max(0, Math.floor(value));
      return n <= 1 && unit === "second" ? "just now" : `${n} ${unit}${n === 1 ? "" : "s"} ago`;
    }
    value /= size;
  }
  return "";
}

/** "sha256:be2656061b53..." -> "be2656061b53" (12 chars, like `docker images`). */
export function shortId(id: string): string {
  return id.replace(/^sha256:/, "").slice(0, 12);
}
