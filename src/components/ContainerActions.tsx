import { Pause, Play, RotateCw, ScrollText, Square, Trash2 } from "lucide-react";
import { containerAction, ContainerAction, removeContainer } from "../api";
import { useAction } from "../hooks/useAction";
import { useFeedback } from "./Feedback";
import { IconButton, IconSpacer } from "./IconButton";

interface Props {
  profile: string;
  id: string;
  name: string;
  state: string;
  /** Called after any action finishes (refresh the list). */
  onChanged: () => void;
  /** Called after the container was removed. */
  onRemoved?: () => void;
  /** If given, a "Logs & details" button is shown (table rows). */
  onOpen?: () => void;
  /** Table rows: no Pause/Resume, to keep rows compact. */
  compact?: boolean;
}

/**
 * Icon buttons for one container. Only actions that make sense for its state
 * are shown, but every slot keeps its place so rows line up:
 *
 *   [Start|Stop] [Restart] [Pause|Resume] [Logs]  │  [Remove]
 *
 * Colours hint at what each does (green start, amber stop, blue restart).
 * Remove is red, last, and set apart by a divider so it's hard to hit by
 * accident; it also asks for confirmation. Start/Stop/Restart don't ask:
 * they're easy to undo, and asking every time trains people to click
 * "OK" without reading.
 */
export function ContainerActions({ profile, id, name, state, onChanged, onRemoved, onOpen, compact }: Props) {
  const { confirm } = useFeedback();
  const { run, busy } = useAction(onChanged);
  const working = busy();

  const act = (action: ContainerAction, done: string) =>
    run(action, () => containerAction(profile, id, action), `${name}: ${done}`);

  const askRemove = () =>
    confirm({
      title: `Remove ${name}?`,
      body: (
        <>
          <p>
            The container <strong>{name}</strong> will be permanently deleted
            {state === "running" ? ". It's running, so it will be stopped first." : "."}
          </p>
          <p className="muted small">Named volumes are always kept. The image is kept.</p>
        </>
      ),
      confirmLabel: "Remove",
      danger: true,
      options: [{ key: "volumes", label: "Also remove its anonymous volumes", hint: "unnamed volumes only this container uses" }],
      onConfirm: (o) =>
        run("remove", () => removeContainer(profile, id, state === "running", !!o.volumes), `${name}: removed`).then(
          (ok) => ok && onRemoved?.(),
        ),
    });

  const running = state === "running";
  const paused = state === "paused";
  const common = { disabled: working };

  return (
    <div className="icon-actions">
      {running || paused ? (
        <IconButton icon={Square} label="Stop" tone="warning" busy={busy("stop")} onClick={() => act("stop", "stopped")} {...common} />
      ) : (
        <IconButton icon={Play} label="Start" tone="success" busy={busy("start")} onClick={() => act("start", "started")} {...common} />
      )}
      {running ? (
        <IconButton icon={RotateCw} label="Restart" tone="info" busy={busy("restart")} onClick={() => act("restart", "restarted")} {...common} />
      ) : (
        <IconSpacer />
      )}
      {!compact &&
        (running ? (
          <IconButton icon={Pause} label="Pause" tone="pause" busy={busy("pause")} onClick={() => act("pause", "paused")} {...common} />
        ) : paused ? (
          <IconButton icon={Play} label="Resume" tone="success" busy={busy("unpause")} onClick={() => act("unpause", "resumed")} {...common} />
        ) : (
          <IconSpacer />
        ))}
      {onOpen && <IconButton icon={ScrollText} label="Logs & details" tone="accent" onClick={onOpen} />}
      <span className="icon-divider" aria-hidden />
      <IconButton icon={Trash2} label="Remove" tone="danger" busy={busy("remove")} onClick={askRemove} {...common} />
    </div>
  );
}
