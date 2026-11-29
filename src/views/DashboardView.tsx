import { Box, Cpu, HardDrive, Layers, LucideIcon, MemoryStick, Network } from "lucide-react";
import { ColimaInstance, containerStats, engineInfo, listNetworks, listVolumes } from "../api";
import { Column, DataTable } from "../components/DataTable";
import { ErrorState } from "../components/ErrorState";
import { StateBadge } from "../components/StateBadge";
import { formatBytes } from "../format";
import { usePolling } from "../hooks/usePolling";
import type { ContainerStats } from "../api";

interface DashboardProps {
  profile: string;
  instance: ColimaInstance | undefined;
}

/** A thin horizontal bar, 0–100%. */
function Meter({ percent }: { percent: number }) {
  return (
    <div className="meter">
      <div className="meter-fill" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </div>
  );
}

const statColumns: Column<ContainerStats>[] = [
  { key: "name", label: "Container", sortValue: (s) => s.name, render: (s) => <span className="strong">{s.name}</span> },
  {
    key: "cpu",
    label: "CPU",
    sortValue: (s) => s.cpu_percent,
    width: "30%",
    render: (s) => (
      <div className="meter-cell">
        <Meter percent={s.cpu_percent} />
        <span className="mono small">{s.cpu_percent.toFixed(1)}%</span>
      </div>
    ),
  },
  {
    key: "mem",
    label: "Memory",
    sortValue: (s) => s.memory_used,
    width: "34%",
    render: (s) => (
      <div className="meter-cell">
        <Meter percent={(s.memory_used / (s.memory_limit || 1)) * 100} />
        <span className="mono small">
          {formatBytes(s.memory_used)} / {formatBytes(s.memory_limit)}
        </span>
      </div>
    ),
  },
];

interface TileProps {
  label: string;
  value: string | number;
  sub?: string;
  icon: LucideIcon;
  color: string;
}

/** A labelled number tile with a small coloured icon. */
function Tile({ label, value, sub, icon: Icon, color }: TileProps) {
  return (
    <div className="tile">
      <div className="tile-head muted small">
        <Icon size={14} color={color} aria-hidden />
        {label}
      </div>
      <div className="tile-value">{value}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  );
}

/**
 * Overview: Colima VM status, counts of everything, and live per-container
 * CPU / memory (refreshed every 3 s).
 */
export function DashboardView({ profile, instance }: DashboardProps) {
  const info = usePolling(() => engineInfo(profile), 5000, [profile]);
  const stats = usePolling(() => containerStats(profile), 3000, [profile]);
  // Volume/network counts change rarely, so poll them slowly.
  const counts = usePolling(
    async () => {
      const [v, n] = await Promise.all([listVolumes(profile), listNetworks(profile)]);
      return { volumes: v.length, networks: n.length };
    },
    15000,
    [profile],
  );

  const e = info.data;
  const totalCpu = stats.data?.reduce((sum, s) => sum + s.cpu_percent, 0) ?? 0;
  const totalMem = stats.data?.reduce((sum, s) => sum + s.memory_used, 0) ?? 0;

  return (
    <>
      <header className="content-header">
        <h1>Dashboard</h1>
      </header>

      {/* Colima VM summary */}
      <section className="card vm-card">
        <div className="card-title">
          <span>
            Colima · <span className="strong">{profile}</span>
          </span>
          {instance && <StateBadge state={instance.status} />}
        </div>
        {instance ? (
          <div className="muted small">
            {instance.cpus} CPUs · {formatBytes(instance.memory)} memory · {formatBytes(instance.disk)} disk ·{" "}
            {instance.runtime} {e && `· Docker ${e.server_version} on ${e.os}`}
          </div>
        ) : (
          <div className="muted small">Looking for Colima…</div>
        )}
      </section>

      {info.error ? (
        <ErrorState error={info.error} />
      ) : (
        <>
          <div className="tiles">
            <Tile
              icon={Box}
              color="var(--c-blue)"
              label="Containers"
              value={e ? e.containers_running + e.containers_paused + e.containers_stopped : "–"}
              sub={e && `${e.containers_running} running · ${e.containers_stopped} stopped`}
            />
            <Tile icon={Layers} color="var(--c-violet)" label="Images" value={e?.images ?? "–"} />
            <Tile icon={HardDrive} color="var(--c-teal)" label="Volumes" value={counts.data?.volumes ?? "–"} />
            <Tile icon={Network} color="var(--c-cyan)" label="Networks" value={counts.data?.networks ?? "–"} />
            <Tile
              icon={Cpu}
              color="var(--c-indigo)"
              label="Container CPU"
              value={stats.data ? `${totalCpu.toFixed(1)}%` : "–"}
              sub={e ? `of ${e.cpus * 100}% (${e.cpus} cores)` : undefined}
            />
            <Tile
              icon={MemoryStick}
              color="var(--c-amber)"
              label="Container memory"
              value={stats.data ? formatBytes(totalMem) : "–"}
              sub={e ? `of ${formatBytes(e.memory)}` : undefined}
            />
          </div>

          <h2>Live usage</h2>
          {stats.error && <ErrorState error={stats.error} />}
          {!stats.data && !stats.error && <p className="muted">Measuring…</p>}
          {stats.data && (
            <DataTable
              rows={stats.data}
              columns={statColumns}
              rowKey={(s) => s.id}
              initialSort={{ key: "cpu", dir: "desc" }}
              emptyText="No running containers."
            />
          )}
        </>
      )}
    </>
  );
}
