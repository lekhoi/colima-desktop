import { ReactNode, useMemo, useState } from "react";

/** How to show one column of a table. */
export interface Column<T> {
  key: string;
  label: string;
  /** What to display in the cell. Defaults to `sortValue`. */
  render?: (row: T) => ReactNode;
  /** The value used for sorting and searching. */
  sortValue: (row: T) => string | number;
  align?: "left" | "right";
  width?: string;
}

interface DataTableProps<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  /** Column to sort by initially. */
  initialSort?: { key: string; dir: "asc" | "desc" };
  /** Shown when there are no rows. */
  emptyText: string;
}

/**
 * A generic table: click a header to sort (click again to reverse), and type
 * in the search box to filter rows by any column's text.
 */
export function DataTable<T>({ rows, columns, rowKey, initialSort, emptyText }: DataTableProps<T>) {
  const [sort, setSort] = useState(initialSort ?? { key: columns[0].key, dir: "asc" as const });
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? rows.filter((r) => columns.some((c) => String(c.sortValue(r)).toLowerCase().includes(q)))
      : rows;
    const col = columns.find((c) => c.key === sort.key) ?? columns[0];
    const sign = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const x = col.sortValue(a);
      const y = col.sortValue(b);
      if (typeof x === "number" && typeof y === "number") return (x - y) * sign;
      return String(x).localeCompare(String(y), undefined, { numeric: true }) * sign;
    });
  }, [rows, columns, sort, query]);

  const toggleSort = (key: string) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  return (
    <div>
      <div className="table-toolbar">
        <input
          className="search"
          placeholder="Search…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="muted">
          {visible.length === rows.length ? `${rows.length} items` : `${visible.length} of ${rows.length}`}
        </span>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  style={{ textAlign: c.align ?? "left", width: c.width }}
                  onClick={() => toggleSort(c.key)}
                >
                  {c.label}
                  <span className="sort-arrow">{sort.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align ?? "left" }}>
                    {c.render ? c.render(row) : c.sortValue(row)}
                  </td>
                ))}
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="empty-row">
                  {rows.length === 0 ? emptyText : "No matches."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
