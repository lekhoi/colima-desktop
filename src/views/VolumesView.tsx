import { Trash2 } from "lucide-react";
import { useState } from "react";
import { listVolumes, removeVolumes, unusedVolumes, Volume } from "../api";
import { Column, DataTable } from "../components/DataTable";
import { useFeedback } from "../components/Feedback";
import { IconButton } from "../components/IconButton";
import { PruneDialog } from "../components/PruneDialog";
import { useAction } from "../hooks/useAction";
import { removedMessage } from "./ImagesView";
import { Page } from "../components/Page";
import { timeAgo } from "../format";
import { usePolling } from "../hooks/usePolling";

const baseColumns: Column<Volume>[] = [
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

/** Named and anonymous volumes, with remove and prune. Refreshes every 10 s. */
export function VolumesView({ profile }: { profile: string }) {
  const { data, error, loading, refresh } = usePolling(() => listVolumes(profile), 10000, [profile]);
  const { confirm } = useFeedback();
  const { run, busy } = useAction(refresh);
  const [pruning, setPruning] = useState(false);

  const askRemove = (v: Volume) =>
    confirm({
      title: `Remove volume ${v.name}?`,
      body: (
        <>
          <p>
            The volume <strong className="mono">{v.name}</strong> and <strong>all data stored in it</strong> will be
            permanently deleted. This can't be undone.
          </p>
          <p className="muted small">Docker refuses if a container (even a stopped one) still uses it.</p>
        </>
      ),
      confirmLabel: "Delete volume",
      danger: true,
      onConfirm: () =>
        run(v.name, () => removeVolumes(profile, [v.name]), (r) => {
          if (r.failed.length) throw new Error(r.failed[0][1]);
          return removedMessage(r, "volume");
        }),
    });

  const columns: Column<Volume>[] = [
    ...baseColumns,
    {
      key: "actions",
      label: "",
      sortValue: () => "",
      render: (v) => (
        <div className="icon-actions">
          <IconButton icon={Trash2} label="Remove" tone="danger" busy={busy(v.name)} onClick={() => askRemove(v)} />
        </div>
      ),
    },
  ];

  return (
    <Page
      title="Volumes"
      subtitle={data && `${data.length} volumes`}
      loading={loading}
      error={error}
      ready={!!data}
      onRefresh={refresh}
      extraActions={
        <button className="button" disabled={busy("prune")} onClick={() => setPruning(true)}>
          {busy("prune") ? "Pruning…" : "Prune…"}
        </button>
      }
    >
      {pruning && (
        <PruneDialog
          title="Prune volumes"
          intro={
            <p>
              Remove volumes that no container (running or stopped) uses. <strong>The data inside them is lost.</strong>
            </p>
          }
          load={async () => (await unusedVolumes(profile)).map((name) => ({ key: name, label: name }))}
          deps={[profile]}
          onConfirm={(items) => run("prune", () => removeVolumes(profile, items.map((i) => i.key)), (r) => removedMessage(r, "volume"))}
          onClose={() => setPruning(false)}
        />
      )}
      <DataTable
        rows={data ?? []}
        columns={columns}
        rowKey={(v) => v.name}
        emptyText="No volumes."
      />
    </Page>
  );
}
