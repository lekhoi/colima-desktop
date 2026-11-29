import { ReactNode, useEffect, useState } from "react";
import { toAppError } from "../api";
import { formatBytes } from "../format";
import { Modal } from "./Modal";

export interface PruneItem {
  key: string; // what to pass to the remove call
  label: string;
  size?: number;
}

interface Props {
  title: string;
  intro: ReactNode;
  /** Optional controls above the list (e.g. "dangling only" toggle). */
  controls?: ReactNode;
  /** Lists what would be removed. Re-run when `deps` change. */
  load: () => Promise<PruneItem[]>;
  deps: unknown[];
  onConfirm: (items: PruneItem[]) => void;
  onClose: () => void;
}

/**
 * Two-step prune: first shows exactly which items would be removed (nothing
 * is deleted yet), then removes exactly those when you confirm.
 */
export function PruneDialog({ title, intro, controls, load, deps, onConfirm, onClose }: Props) {
  const [items, setItems] = useState<PruneItem[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    setItems(undefined);
    setError(undefined);
    load().then(setItems, (e) => setError(toAppError(e).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const total = items?.reduce((sum, i) => sum + (i.size ?? 0), 0) ?? 0;
  const hasSizes = items?.some((i) => i.size !== undefined);

  return (
    <Modal
      title={title}
      wide
      onClose={onClose}
      actions={
        <>
          <button className="button" onClick={onClose} autoFocus>Cancel</button>
          <button
            className="button danger"
            disabled={!items || items.length === 0}
            onClick={() => {
              onClose();
              if (items) onConfirm(items);
            }}
          >
            {items ? `Remove ${items.length} item${items.length === 1 ? "" : "s"}` : "Remove"}
          </button>
        </>
      }
    >
      {intro}
      {controls}
      {error && <p className="error-text">{error}</p>}
      {!items && !error && <p className="muted">Finding unused items…</p>}
      {items && items.length === 0 && <p className="muted">Nothing to remove. Everything is in use.</p>}
      {items && items.length > 0 && (
        <>
          <p>
            {items.length === 1 ? "This item" : `These ${items.length} items`} will be <strong>permanently deleted</strong>
            {hasSizes && <> (about {formatBytes(total)})</>}:
          </p>
          <ul className="prune-list mono small">
            {items.map((i) => (
              <li key={i.key}>
                <span>{i.label}</span>
                {i.size !== undefined && <span className="muted">{formatBytes(i.size)}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
