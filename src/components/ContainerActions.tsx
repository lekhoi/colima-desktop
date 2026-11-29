import { containerAction, ContainerAction, removeContainer } from "../api";
import { useFeedback } from "./Feedback";
import { useAction } from "../hooks/useAction";

interface Props {
  profile: string;
  id: string;
  name: string;
  state: string;
  /** Called after any action finishes (refresh the list). */
  onChanged: () => void;
  /** Called after the container was removed. */
  onRemoved?: () => void;
  /** Fewer buttons, for table rows (no Pause/Resume). */
  compact?: boolean;
}

/**
 * Start / Stop / Restart / Pause / Remove buttons for one container. Which
 * buttons show depends on its state. Remove and Stop ask for confirmation.
 */
export function ContainerActions({ profile, id, name, state, onChanged, onRemoved, compact }: Props) {
  const { confirm } = useFeedback();
  const { run, busy } = useAction(onChanged);
  const working = busy();

  const act = (action: ContainerAction, done: string) =>
    run(action, () => containerAction(profile, id, action), `${name}: ${done}`);

  const askStop = () =>
    confirm({
      title: `Stop ${name}?`,
      body: <p>The container <strong>{name}</strong> will be stopped. Its data is kept and you can start it again.</p>,
      confirmLabel: "Stop",
      onConfirm: () => act("stop", "stopped"),
    });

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
  return (
    <div className={compact ? "row-actions nowrap" : "row-actions"}>
      {!running && !paused && (
        <button className="button small" disabled={working} onClick={() => act("start", "started")}>
          {busy("start") ? "Starting…" : "Start"}
        </button>
      )}
      {(running || paused) && (
        <button className="button small" disabled={working} onClick={askStop}>
          {busy("stop") ? "Stopping…" : "Stop"}
        </button>
      )}
      {running && (
        <button className="button small" disabled={working} onClick={() => act("restart", "restarted")}>
          {busy("restart") ? "Restarting…" : "Restart"}
        </button>
      )}
      {running && !compact && (
        <button className="button small" disabled={working} onClick={() => act("pause", "paused")}>
          Pause
        </button>
      )}
      {paused && !compact && (
        <button className="button small" disabled={working} onClick={() => act("unpause", "resumed")}>
          Resume
        </button>
      )}
      <button className="button small danger-text" disabled={working} onClick={askRemove}>
        {busy("remove") ? "Removing…" : "Remove"}
      </button>
    </div>
  );
}
