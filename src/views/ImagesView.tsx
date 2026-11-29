import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Image, listImages, removeImages, RemoveResult, unusedImages } from "../api";
import { Column, DataTable } from "../components/DataTable";
import { useFeedback } from "../components/Feedback";
import { IconButton } from "../components/IconButton";
import { PruneDialog } from "../components/PruneDialog";
import { useAction } from "../hooks/useAction";
import { Page } from "../components/Page";
import { formatBytes, shortId, timeAgo } from "../format";
import { usePolling } from "../hooks/usePolling";

/** Toast text for a finished removal. */
export function removedMessage(r: RemoveResult, noun: string): string {
  const parts = [`Removed ${r.removed.length} ${noun}${r.removed.length === 1 ? "" : "s"}`];
  if (r.reclaimed > 0) parts.push(`freed ${formatBytes(r.reclaimed)}`);
  if (r.failed.length) parts.push(`${r.failed.length} failed: ${r.failed[0][1]}`);
  return parts.join(" · ");
}

const baseColumns: Column<Image>[] = [
  {
    key: "tag",
    label: "Repository:Tag",
    sortValue: (i) => i.tags[0] ?? "<none>",
    render: (i) =>
      i.tags.length ? (
        i.tags.map((t) => <div key={t} className="mono">{t}</div>)
      ) : (
        <span className="muted">&lt;none&gt; (dangling)</span>
      ),
  },
  { key: "id", label: "Image ID", sortValue: (i) => shortId(i.id), render: (i) => <span className="mono">{shortId(i.id)}</span> },
  { key: "size", label: "Size", sortValue: (i) => i.size, render: (i) => formatBytes(i.size), align: "right" },
  { key: "created", label: "Created", sortValue: (i) => i.created, render: (i) => timeAgo(i.created) },
];

/** Local images, with remove and prune. Refreshes every 10 s. */
export function ImagesView({ profile }: { profile: string }) {
  const { data, error, loading, refresh } = usePolling(() => listImages(profile), 10000, [profile]);
  const total = data?.reduce((sum, i) => sum + i.size, 0) ?? 0;
  const { confirm } = useFeedback();
  const { run, busy } = useAction(refresh);
  const [pruning, setPruning] = useState(false);
  const [danglingOnly, setDanglingOnly] = useState(true);

  const askRemove = (i: Image) => {
    const name = i.tags[0] ?? shortId(i.id);
    confirm({
      title: `Remove image ${name}?`,
      body: (
        <>
          <p>
            The image <strong className="mono">{name}</strong> ({formatBytes(i.size)}) will be deleted
            {i.tags.length > 1 && <>, including its other tags: {i.tags.slice(1).join(", ")}</>}. You can pull it again later.
          </p>
          {i.containers > 0 && (
            <p className="muted small">
              {i.containers} container{i.containers === 1 ? " uses" : "s use"} it, so Docker will refuse unless you force it.
            </p>
          )}
        </>
      ),
      confirmLabel: "Remove",
      danger: true,
      options: [{ key: "force", label: "Force", hint: "remove even if a stopped container uses it" }],
      // Removing by ID deletes the image and all its tags.
      onConfirm: (o) => run(i.id, () => removeImages(profile, [i.id], !!o.force), (r) => {
        if (r.failed.length) throw new Error(r.failed[0][1]);
        return removedMessage(r, "image");
      }),
    });
  };

  const columns: Column<Image>[] = [
    ...baseColumns,
    {
      key: "actions",
      label: "",
      sortValue: () => "",
      render: (i) => (
        <div className="icon-actions">
          <IconButton icon={Trash2} label="Remove" tone="danger" busy={busy(i.id)} onClick={() => askRemove(i)} />
        </div>
      ),
    },
  ];

  return (
    <Page
      title="Images"
      subtitle={data && `${data.length} images · ${formatBytes(total)} total`}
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
          title="Prune images"
          intro={<p>Remove images that no container (running or stopped) uses.</p>}
          controls={
            <label className="checkbox">
              <input type="checkbox" checked={danglingOnly} onChange={(e) => setDanglingOnly(e.target.checked)} />
              <span>Only dangling images <span className="muted small">— untagged leftovers from rebuilds and pulls</span></span>
            </label>
          }
          load={async () => (await unusedImages(profile, danglingOnly)).map((c) => ({ key: c.id, label: c.label, size: c.size }))}
          deps={[profile, danglingOnly]}
          onConfirm={(items) => run("prune", () => removeImages(profile, items.map((i) => i.key), false), (r) => removedMessage(r, "image"))}
          onClose={() => setPruning(false)}
        />
      )}
      <DataTable
        rows={data ?? []}
        columns={columns}
        rowKey={(i) => i.id}
        initialSort={{ key: "size", dir: "desc" }}
        emptyText="No images yet. Try `docker pull alpine`."
      />
    </Page>
  );
}
