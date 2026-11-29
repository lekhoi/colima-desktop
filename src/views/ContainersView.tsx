import { Container, listContainers } from "../api";
import { ContainerActions } from "../components/ContainerActions";
import { Column, DataTable } from "../components/DataTable";
import { Page } from "../components/Page";
import { StateBadge } from "../components/StateBadge";
import { usePolling } from "../hooks/usePolling";
import { ContainerDetailView } from "./ContainerDetailView";

/** Table columns. Name opens the details page; the last column holds actions. */
const makeColumns = (profile: string, open: (id: string) => void, refresh: () => void): Column<Container>[] => [
  {
    key: "name",
    label: "Name",
    sortValue: (c) => c.name,
    render: (c) => (
      <>
        <button className="link-button strong break" onClick={() => open(c.id)} title="Show details and logs">
          {c.name}
        </button>
        {c.compose_project && <div className="muted small">compose: {c.compose_project}</div>}
      </>
    ),
  },
  { key: "image", label: "Image", sortValue: (c) => c.image, render: (c) => <span className="mono small break">{c.image}</span> },
  {
    key: "state",
    label: "State",
    // Sort by state, then by Docker's status text ("Up 3 hours", "Exited (0) 2 days ago").
    sortValue: (c) => `${c.state} ${c.status}`,
    render: (c) => (
      <>
        <StateBadge state={c.state} />
        <div className="muted small">{c.status}</div>
      </>
    ),
  },
  {
    key: "ports",
    label: "Ports",
    sortValue: (c) => c.ports.join(", "),
    render: (c) =>
      c.ports.length ? c.ports.map((p) => <div key={p} className="mono small nowrap">{p}</div>) : "—",
  },
  {
    key: "actions",
    label: "",
    sortValue: () => "",
    render: (c) => <ContainerActions profile={profile} id={c.id} name={c.name} state={c.state} onChanged={refresh} onOpen={() => open(c.id)} compact />,
  },
];

interface ContainersViewProps {
  profile: string;
  /** The container whose details are open, if any. Kept in App so that
   *  clicking "Containers" in the sidebar always returns to the list. */
  selected: string | undefined;
  setSelected: (id: string | undefined) => void;
}

/**
 * All containers, including stopped ones. Refreshes every 5 s.
 * Clicking a name shows that container's details and logs.
 */
export function ContainersView({ profile, selected, setSelected }: ContainersViewProps) {
  const { data, error, loading, refresh } = usePolling(() => listContainers(profile), 5000, [profile]);

  if (selected) {
    return <ContainerDetailView profile={profile} id={selected} onBack={() => { setSelected(undefined); refresh(); }} />;
  }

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
        columns={makeColumns(profile, setSelected, refresh)}
        rowKey={(c) => c.id}
        initialSort={{ key: "state", dir: "desc" }}
        emptyText="No containers yet. Try `docker run hello-world`."
      />
    </Page>
  );
}
