import { ReactNode, useEffect } from "react";

interface ModalProps {
  title: string;
  children: ReactNode;
  /** Buttons along the bottom. */
  actions: ReactNode;
  /** Called on Escape / clicking outside. Omit to make the modal un-dismissable. */
  onClose?: () => void;
  wide?: boolean;
}

/** A centred dialog box over a dimmed background. */
export function Modal({ title, children, actions, onClose, wide }: ModalProps) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={wide ? "modal wide" : "modal"} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2 className="modal-title">{title}</h2>
        <div className="modal-body">{children}</div>
        <div className="modal-actions">{actions}</div>
      </div>
    </div>
  );
}
