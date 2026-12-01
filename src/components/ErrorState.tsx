import { AppError } from "../api";

/** Friendly titles and hints for each kind of backend error. */
const COPY: Record<AppError["kind"], { title: string; hint: string }> = {
  colima_not_found: {
    title: "Colima isn't set up yet",
    hint: "Reopen Colima Desktop to run the setup, or install Colima yourself with `brew install colima docker`.",
  },
  colima_not_running: {
    title: "Colima is not running",
    hint: "Start it in a terminal with `colima start`. This page refreshes automatically.",
  },
  docker_unreachable: {
    title: "Can't reach Docker",
    hint: "Colima may be stopped, starting or stopping (check with `colima status`). This page retries automatically.",
  },
  other: { title: "Something went wrong", hint: "" },
};

export function ErrorState({ error }: { error: AppError }) {
  const copy = COPY[error.kind];
  return (
    <div className="notice">
      <strong>{copy.title}</strong>
      {copy.hint && <p>{copy.hint}</p>}
      <p className="muted small">{error.message}</p>
    </div>
  );
}
