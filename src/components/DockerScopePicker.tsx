import { DockerScope } from "../api";

const SCOPES: { value: DockerScope; label: string; hint: (folders: string) => string }[] = [
  {
    value: "project_folders",
    label: "In my project folders (recommended)",
    hint: (folders) =>
      `Inside ${folders}, docker and docker compose use Colima Desktop. Elsewhere, your usual Docker. ` +
      "Adds a small hook to ~/.zprofile.",
  },
  {
    value: "everywhere",
    label: "Everywhere",
    hint: () =>
      "Plain docker and docker compose commands use Colima Desktop. Your previous choice is restored if you change this.",
  },
  {
    value: "on_request",
    label: "Only when I ask",
    hint: () => "Use docker --context colima-desktop …. Nothing else changes.",
  },
];

/**
 * "When should docker use Colima Desktop?" Used in the setup wizard and in
 * Settings. `folders` is the shared folders, already written with ~.
 */
export function DockerScopePicker({
  value,
  onChange,
  folders,
  disabled,
}: {
  value: DockerScope;
  onChange: (scope: DockerScope) => void;
  folders: string[];
  disabled?: boolean;
}) {
  const list = folders.length > 0 ? folders.join(", ") : "your shared folders (none yet)";
  return (
    <div className="choice-list">
      {SCOPES.map((s) => (
        <label key={s.value} className={value === s.value ? "choice selected" : "choice"}>
          <input type="radio" checked={value === s.value} disabled={disabled} onChange={() => onChange(s.value)} />
          <div>
            <strong>{s.label}</strong>
            <div className="muted small">{s.hint(list)}</div>
          </div>
        </label>
      ))}
    </div>
  );
}

/** "/Users/khoi/Projects" → "~/Projects". */
export function tildePath(path: string, home: string): string {
  return path === home ? "~" : path.startsWith(home + "/") ? "~" + path.slice(home.length) : path;
}
