import { ReactNode, useState } from "react";
import { containerDetails } from "../api";
import { ContainerActions } from "../components/ContainerActions";
import { ErrorState } from "../components/ErrorState";
import { LogViewer } from "../components/LogViewer";
import { StateBadge } from "../components/StateBadge";
import { shortId, timeAgo } from "../format";
import { usePolling } from "../hooks/usePolling";

interface Props {
  profile: string;
  id: string;
  onBack: () => void;
}

/** One container: actions at the top, then Logs and Info tabs. */
export function ContainerDetailView({ profile, id, onBack }: Props) {
  const { data: d, error, refresh } = usePolling(() => containerDetails(profile, id), 5000, [profile, id]);
  const [tab, setTab] = useState<"logs" | "info">("logs");

  return (
    <>
      <button className="link-button" onClick={onBack} title="Back to the list (⌘[)">← Containers</button>
      <header className="content-header">
        <div>
          <h1>
            {d?.name ?? shortId(id)} {d && <StateBadge state={d.state} />}
          </h1>
          {d && <div className="muted small mono">{d.image} · {shortId(d.id)}</div>}
        </div>
        {d && <ContainerActions profile={profile} id={id} name={d.name} state={d.state} onChanged={refresh} onRemoved={onBack} />}
      </header>

      {error && <ErrorState error={error} />}

      <div className="tabs">
        <button className={tab === "logs" ? "tab active" : "tab"} onClick={() => setTab("logs")}>Logs</button>
        <button className={tab === "info" ? "tab active" : "tab"} onClick={() => setTab("info")}>Info</button>
      </div>

      {tab === "logs" && <LogViewer profile={profile} containerId={id} />}
      {tab === "info" && d && (
        <div className="info-grid">
          <Section title="Overview">
            <dl className="facts">
              <dt>Status</dt>
              <dd>
                {d.state}
                {d.state === "exited" && ` (exit code ${d.exit_code})`}
                {d.health && ` · ${d.health}`}
              </dd>
              <dt>Created</dt><dd>{timeAgo(new Date(d.created))}</dd>
              {d.state === "running" && (<><dt>Started</dt><dd>{timeAgo(new Date(d.started_at))}</dd></>)}
              <dt>Command</dt><dd className="mono small">{d.command || "—"}</dd>
              <dt>Working dir</dt><dd className="mono small">{d.working_dir || "—"}</dd>
              <dt>Restart policy</dt><dd>{d.restart_policy} ({d.restart_count} restarts)</dd>
            </dl>
          </Section>
          <Section title="Ports">
            <List items={d.ports} empty="No ports exposed." />
          </Section>
          <Section title="Mounts">
            <List
              items={d.mounts.map((m) => `${m.kind}: ${m.source} → ${m.destination}${m.read_only ? " (read-only)" : ""}`)}
              empty="No mounts."
            />
          </Section>
          <Section title="Networks">
            <List items={d.networks.map((n) => `${n.name}${n.ip_address ? ` — ${n.ip_address}` : ""}`)} empty="No networks." />
          </Section>
          <Section title="Environment">
            <List items={d.env} empty="No environment variables." />
          </Section>
          <Section title="Labels">
            <List items={d.labels.map(([k, v]) => `${k}=${v}`)} empty="No labels." />
          </Section>
        </div>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-title strong">{title}</div>
      {children}
    </section>
  );
}

function List({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <div className="muted small">{empty}</div>;
  return (
    <ul className="plain-list mono small">
      {items.map((i) => <li key={i}>{i}</li>)}
    </ul>
  );
}
