import { listNetworks, Network } from "../api";
import { Column, DataTable } from "../components/DataTable";
import { Page } from "../components/Page";
import { usePolling } from "../hooks/usePolling";

// Networks Docker creates itself; marked so they stand out from your own.
const BUILT_IN = new Set(["bridge", "host", "none"]);

const columns: Column<Network>[] = [
  {
    key: "name",
    label: "Name",
    sortValue: (n) => n.name,
    render: (n) => (
      <>
        <span className="mono">{n.name}</span>
        {BUILT_IN.has(n.name) && <span className="badge badge-grey inline">built-in</span>}
        {n.internal && <span className="badge badge-amber inline">internal</span>}
      </>
    ),
  },
  { key: "driver", label: "Driver", sortValue: (n) => n.driver },
  { key: "scope", label: "Scope", sortValue: (n) => n.scope },
  { key: "subnet", label: "Subnet", sortValue: (n) => n.subnet ?? "", render: (n) => <span className="mono">{n.subnet ?? "—"}</span> },
];

/** Docker networks. Refreshes every 10 s. */
export function NetworksView({ profile }: { profile: string }) {
  const { data, error, loading, refresh } = usePolling(() => listNetworks(profile), 10000, [profile]);
  return (
    <Page
      title="Networks"
      subtitle={data && `${data.length} networks`}
      loading={loading}
      error={error}
      ready={!!data}
      onRefresh={refresh}
    >
      <DataTable rows={data ?? []} columns={columns} rowKey={(n) => n.id} emptyText="No networks." />
    </Page>
  );
}
