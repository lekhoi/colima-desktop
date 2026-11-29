import { listVolumes, Volume } from "../api";
import { Column, DataTable } from "../components/DataTable";
import { Page } from "../components/Page";
import { timeAgo } from "../format";
import { usePolling } from "../hooks/usePolling";

const columns: Column<Volume>[] = [
  { key: "name", label: "Name", sortValue: (v) => v.name, render: (v) => <span className="mono">{v.name}</span> },
  { key: "driver", label: "Driver", sortValue: (v) => v.driver },
  {
    key: "mountpoint",
    label: "Mountpoint (inside the VM)",
    sortValue: (v) => v.mountpoint,
    render: (v) => <span className="mono small muted">{v.mountpoint}</span>,
  },
  {
    key: "created",
    label: "Created",
    sortValue: (v) => (v.created ? Date.parse(v.created) : 0),
    render: (v) => (v.created ? timeAgo(new Date(v.created)) : "—"),
  },
];

/** Named and anonymous volumes. Refreshes every 10 s. */
export function VolumesView({ profile }: { profile: string }) {
  const { data, error, loading, refresh } = usePolling(() => listVolumes(profile), 10000, [profile]);
  return (
    <Page
      title="Volumes"
      subtitle={data && `${data.length} volumes`}
      loading={loading}
      error={error}
      ready={!!data}
      onRefresh={refresh}
    >
      <DataTable
        rows={data ?? []}
        columns={columns}
        rowKey={(v) => v.name}
        emptyText="No volumes."
      />
    </Page>
  );
}
