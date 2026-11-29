import { Play, Power, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { colimaAction, ColimaInstance } from "../api";
import { useFeedback } from "../components/Feedback";
import { IconButton } from "../components/IconButton";
import { Page } from "../components/Page";
import { StateBadge } from "../components/StateBadge";
import { formatBytes } from "../format";
import { useAction } from "../hooks/useAction";
import { Polled } from "../hooks/usePolling";

type Action = "start" | "stop" | "restart";

/**
 * Every Colima instance ("profile") with its resources, plus Start / Stop /
 * Restart. Those take a while (often a minute), so colima's own output is
 * shown live underneath. The instance list comes from App (the sidebar
 * needs it too).
 */
export function ColimaView({ instances }: { instances: Polled<ColimaInstance[]> }) {
  const { data, error, loading, refresh } = instances;
  const { confirm } = useFeedback();
  const { run, busy } = useAction(refresh);
  const [output, setOutput] = useState<{ title: string; lines: string[]; done?: boolean }>();
  const box = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [output]);

  const start = (name: string, action: Action) => {
    setOutput({ title: `colima ${action} -p ${name}`, lines: [] });
    const verb = { start: "started", stop: "stopped", restart: "restarted" }[action];
    run(
      "colima",
      () =>
        colimaAction(name, action, (e) =>
          setOutput((o) => o && (e.event === "line" ? { ...o, lines: [...o.lines, e.data] } : { ...o, done: true })),
        ),
      `Colima "${name}" ${verb}`,
    ).then(() => setOutput((o) => o && { ...o, done: true }));
  };

  const ask = (name: string, action: Action) =>
    confirm({
      title: `${action === "stop" ? "Stop" : "Restart"} Colima "${name}"?`,
      body: (
        <p>
          The Colima VM <strong>{name}</strong> will {action === "stop" ? "shut down" : "restart"}.{" "}
          <strong>Every running container in it will stop</strong>
          {action === "restart" && " (containers with a restart policy come back afterwards)"}. Nothing is deleted.
        </p>
      ),
      confirmLabel: action === "stop" ? "Stop Colima" : "Restart Colima",
      danger: action === "stop",
      onConfirm: () => start(name, action),
    });

  const working = busy("colima");

  return (
    <Page
      title="Colima"
      subtitle="Virtual machines managed by Colima. Each profile is a separate VM with its own Docker engine."
      loading={loading}
      error={error}
      ready={!!data}
      onRefresh={refresh}
    >
      {data?.length === 0 && (
        <div className="notice">
          <strong>No Colima instances yet</strong>
          <p>Create one in a terminal with `colima start`.</p>
        </div>
      )}
      <div className="cards">
        {data?.map((i) => {
          const running = i.status.toLowerCase() === "running";
          return (
            <section key={i.name} className="card">
              <div className="card-title">
                <span className="strong">{i.name}</span>
                <StateBadge state={i.status} />
              </div>
              <dl className="facts">
                <dt>CPUs</dt><dd>{i.cpus}</dd>
                <dt>Memory</dt><dd>{formatBytes(i.memory)}</dd>
                <dt>Disk</dt><dd>{formatBytes(i.disk)}</dd>
                <dt>Runtime</dt><dd>{i.runtime || "—"}</dd>
                <dt>Arch</dt><dd>{i.arch || "—"}</dd>
                <dt>Address</dt><dd>{i.address || "—"}</dd>
                {i.details && (
                  <>
                    <dt>Driver</dt><dd>{i.details.driver}</dd>
                    <dt>Mounts</dt><dd>{i.details.mount_type}</dd>
                    <dt>Kubernetes</dt><dd>{i.details.kubernetes ? "enabled" : "off"}</dd>
                    <dt>Docker socket</dt><dd className="mono small">{i.details.docker_socket.replace("unix://", "")}</dd>
                  </>
                )}
              </dl>
              <div className="icon-actions card-actions">
                {running ? (
                  <>
                    <IconButton icon={Power} label="Stop Colima" tone="warning" disabled={working} onClick={() => ask(i.name, "stop")} />
                    <IconButton icon={RotateCw} label="Restart Colima" tone="info" disabled={working} onClick={() => ask(i.name, "restart")} />
                  </>
                ) : (
                  <IconButton icon={Play} label="Start Colima" tone="success" busy={working} onClick={() => start(i.name, "start")} />
                )}
              </div>
            </section>
          );
        })}
      </div>

      {output && (
        <section className="card output-card">
          <div className="card-title">
            <span className="mono small">$ {output.title}</span>
            {output.done ? (
              <button className="button small" onClick={() => setOutput(undefined)}>Close</button>
            ) : (
              <span className="muted small">Running… this can take a minute</span>
            )}
          </div>
          <pre className="log-box short" ref={box}>{output.lines.join("\n") || "Waiting for output…"}</pre>
        </section>
      )}
    </Page>
  );
}
