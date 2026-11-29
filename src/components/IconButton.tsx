import { LoaderCircle, LucideIcon } from "lucide-react";
import { useState } from "react";

export type Tone = "normal" | "success" | "warning" | "pause" | "info" | "accent" | "danger";

interface IconButtonProps {
  icon: LucideIcon;
  /** Shown as a tooltip and read by screen readers. */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Show a spinner instead of the icon (action in progress). */
  busy?: boolean;
  /**
   * Colour of the icon, by what the action does:
   * success = green (start), warning = amber (stop), pause = yellow,
   * info = blue (restart), accent = indigo (view logs), danger = red (remove).
   * Red is kept for destructive actions only.
   */
  tone?: Tone;
}

/**
 * A square icon-only button with a tooltip.
 *
 * The tooltip uses `position: fixed` with coordinates from the button, so it
 * isn't cut off by scrolling containers like tables.
 */
export function IconButton({ icon: Icon, label, onClick, disabled, busy, tone = "normal" }: IconButtonProps) {
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);

  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setTip({ x: r.left + r.width / 2, y: r.top });
  };
  const hide = () => setTip(null);

  return (
    <>
      <button
        type="button"
        className={`icon-button tone-${tone}`}
        aria-label={label}
        disabled={disabled || busy}
        onClick={() => {
          hide();
          onClick();
        }}
        onMouseEnter={(e) => show(e.currentTarget)}
        onMouseLeave={hide}
        onFocus={(e) => show(e.currentTarget)}
        onBlur={hide}
      >
        {busy ? <LoaderCircle size={16} className="spin" /> : <Icon size={16} strokeWidth={2} />}
      </button>
      {tip && (
        <div className="tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {busy ? `${label}…` : label}
        </div>
      )}
    </>
  );
}

/** Invisible stand-in the size of an IconButton, so rows of buttons line up. */
export function IconSpacer() {
  return <span className="icon-button spacer" aria-hidden />;
}
