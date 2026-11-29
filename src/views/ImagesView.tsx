import { Image, listImages } from "../api";
import { Column, DataTable } from "../components/DataTable";
import { Page } from "../components/Page";
import { formatBytes, shortId, timeAgo } from "../format";
import { usePolling } from "../hooks/usePolling";

const columns: Column<Image>[] = [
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

/** Local images. Refreshes every 10 s. */
export function ImagesView({ profile }: { profile: string }) {
  const { data, error, loading, refresh } = usePolling(() => listImages(profile), 10000, [profile]);
  const total = data?.reduce((sum, i) => sum + i.size, 0) ?? 0;

  return (
    <Page
      title="Images"
      subtitle={data && `${data.length} images · ${formatBytes(total)} total`}
      loading={loading}
      error={error}
      ready={!!data}
      onRefresh={refresh}
    >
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
