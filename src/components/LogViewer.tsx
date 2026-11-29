import { useEffect, useMemo, useRef, useState } from "react";
import { LogLine, streamLogs, toAppError } from "../api";

/** Keep at most this many lines in memory; older ones are dropped. */
const MAX_LINES = 10000;

/**
 * Live container logs, like `docker logs -f --tail N`.
 * Options: how many past lines, follow on/off, search (filters lines),
 * and auto-scroll (stick to the bottom as new lines arrive).
 */
export function LogViewer({ profile, containerId }: { profile: string; containerId: string }) {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [tail, setTail] = useState("500");
  const [follow, setFollow] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("Connecting…");
  const box = useRef<HTMLDivElement>(null);

  // (Re)start the stream whenever the container, tail or follow changes.
  // The cleanup function stops the old stream.
  useEffect(() => {
    setLines([]);
    setStatus("Connecting…");
    let stop: (() => void) | undefined;
    let cancelled = false;

    streamLogs(profile, containerId, tail, follow, (e) => {
      if (cancelled) return; // a newer stream has replaced this one
      if (e.event === "lines") {
        setLines((old) => {
          const next = old.concat(e.data);
          return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
        });
        setStatus(follow ? "Following" : "Loaded");
      } else {
        setStatus(e.data.error ? `Stopped: ${e.data.error}` : follow ? "Stream ended (container stopped)" : "Loaded");
      }
    })
      .then((s) => (cancelled ? s() : (stop = s)))
      .catch((err) => setStatus(`Error: ${toAppError(err).message}`));

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [profile, containerId, tail, follow]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? lines.filter((l) => l.text.toLowerCase().includes(q)) : lines;
  }, [lines, query]);

  // Stick to the bottom when auto-scroll is on.
  useEffect(() => {
    if (autoScroll && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [visible, autoScroll]);

  return (
    <div className="logs">
      <div className="table-toolbar wrap">
        <input className="search" placeholder="Search logs…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="inline-field">
          Last
          <select value={tail} onChange={(e) => setTail(e.target.value)}>
            {["100", "500", "1000", "5000", "all"].map((t) => (
              <option key={t} value={t}>{t === "all" ? "all" : `${t} lines`}</option>
            ))}
          </select>
        </label>
        <label className="checkbox inline">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
        </label>
        <label className="checkbox inline">
          <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} /> Auto-scroll
        </label>
        <button className="button" onClick={() => setLines([])}>Clear</button>
        <span className="muted small">
          {status} · {query ? `${visible.length} of ${lines.length}` : lines.length} lines
        </span>
      </div>
      <div className="log-box" ref={box}>
        {visible.map((l, i) => (
          <div key={i} className={l.stream === "stderr" ? "log-line stderr" : "log-line"}>
            {l.text || " "}
          </div>
        ))}
        {visible.length === 0 && <div className="muted">{query ? "No matching lines." : "No output."}</div>}
      </div>
    </div>
  );
}
