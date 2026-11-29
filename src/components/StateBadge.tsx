/** Coloured pill for a container/VM state, e.g. "running" or "exited". */
export function StateBadge({ state }: { state: string }) {
  const s = state.toLowerCase();
  const tone =
    s === "running" ? "green" : s === "paused" || s === "restarting" || s === "created" ? "amber" : "grey";
  return <span className={`badge badge-${tone}`}>{state}</span>;
}
