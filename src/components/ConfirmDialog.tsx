import { ReactNode, useState } from "react";
import { Modal } from "./Modal";

export interface ConfirmOptions {
  title: string;
  /** Explain exactly what will be affected. */
  body: ReactNode;
  confirmLabel: string;
  /** Red button for destructive actions. */
  danger?: boolean;
  /** Optional checkboxes, e.g. "Force". Values are passed to onConfirm. */
  options?: { key: string; label: string; hint?: string }[];
  onConfirm: (options: Record<string, boolean>) => void;
}

/** "Are you sure?" dialog. Rendered by ConfirmProvider; open it with useConfirm(). */
export function ConfirmDialog({ title, body, confirmLabel, danger, options = [], onConfirm, onClose }: ConfirmOptions & { onClose: () => void }) {
  const [values, setValues] = useState<Record<string, boolean>>({});
  return (
    <Modal
      title={title}
      onClose={onClose}
      actions={
        <>
          <button className="button" onClick={onClose} autoFocus>
            Cancel
          </button>
          <button
            className={danger ? "button danger" : "button primary"}
            onClick={() => {
              onClose();
              onConfirm(values);
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      {body}
      {options.map((o) => (
        <label key={o.key} className="checkbox">
          <input
            type="checkbox"
            checked={!!values[o.key]}
            onChange={(e) => setValues({ ...values, [o.key]: e.target.checked })}
          />
          <span>
            {o.label}
            {o.hint && <span className="muted small"> — {o.hint}</span>}
          </span>
        </label>
      ))}
    </Modal>
  );
}
