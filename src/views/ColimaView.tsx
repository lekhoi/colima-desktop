import { ColimaInstance } from "../api";
import { Page } from "../components/Page";
import { StateBadge } from "../components/StateBadge";
import { formatBytes } from "../format";
import { Polled } from "../hooks/usePolling";

/**
 * Every Colima instance ("profile") with its resources. The data is fetched
 * once in App (the sidebar needs it too) and passed in here.
 */
export function ColimaView({ instances }: { instances: Polled<ColimaInstance[]> }) {
  const { data, error, loading, refresh } = instances;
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
        {data?.map((i) => (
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
          </section>
        ))}
      </div>
    </Page>
  );
}
