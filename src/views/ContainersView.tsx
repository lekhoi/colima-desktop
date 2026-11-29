import { Container, listContainers } from "../api";
import { Column, DataTable } from "../components/DataTable";
import { Page } from "../components/Page";
import { StateBadge } from "../components/StateBadge";
import { timeAgo } from "../format";
import { usePolling } from "../hooks/usePolling";

const columns: Column<Container>[] = [
  {
    key: "name",
    label: "Name",
    sortValue: (c) => c.name,
    render: (c) => (
      <>
        <div className="strong">{c.name}</div>
        {c.compose_project && <div className="muted small">compose: {c.compose_project}</div>}
      </>
    ),
  },
  { key: "image", label: "Image", sortValue: (c) => c.image, render: (c) => <span className="mono">{c.image}</span> },
  { key: "state", label: "State", sortValue: (c) => c.state, render: (c) => <StateBadge state={c.state} /> },
  { key: "status", label: "Status", sortValue: (c) => c.status },
  {
    key: "ports",
    label: "Ports",
    sortValue: (c) => c.ports.join(", "),
    render: (c) =>
      c.ports.length ? c.ports.map((p) => <div key={p} className="mono small">{p}</div>) : "—",
  },
  { key: "created", label: "Created", sortValue: (c) => c.created, render: (c) => timeAgo(c.created) },
];

/** All containers, including stopped ones. Refreshes every 5 s. */
export function ContainersView({ profile }: { profile: string }) {
  const { data, error, loading, refresh } = usePolling(() => listContainers(profile), 5000, [profile]);
  const running = data?.filter((c) => c.state === "running").length ?? 0;

  return (
    <Page
      title="Containers"
      subtitle={data && `${running} running · ${data.length} total`}
      loading={loading}
      error={error}
      ready={!!data}
      onRefresh={refresh}
    >
      <DataTable
        rows={data ?? []}
        columns={columns}
        rowKey={(c) => c.id}
        initialSort={{ key: "state", dir: "desc" }}
        emptyText="No containers yet. Try `docker run hello-world`."
      />
    </Page>
  );
}
