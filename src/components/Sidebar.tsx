import type { CSSProperties } from "react";
import { ColimaInstance } from "../api";
import { SECTIONS, SectionId } from "../sections";

interface SidebarProps {
  active: SectionId;
  onSelect: (id: SectionId) => void;
  instances: ColimaInstance[];
  profile: string;
  onProfileChange: (name: string) => void;
}

// Left-hand navigation plus, at the bottom, which Colima profile is active.
// It only reports clicks/choices; App decides what to show.
export function Sidebar({ active, onSelect, instances, profile, onProfileChange }: SidebarProps) {
  const current = instances.find((i) => i.name === profile);
  const running = current?.status.toLowerCase() === "running";

  return (
    <nav className="sidebar">
      <div className="sidebar-brand">Colima Desktop</div>
      <ul>
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <button
              className={s.id === active ? "nav-item active" : "nav-item"}
              style={{ "--nav-color": s.color } as CSSProperties}
              onClick={() => onSelect(s.id)}
            >
              <s.icon className="nav-icon" size={16} color={s.color} aria-hidden />
              {s.label}
            </button>
          </li>
        ))}
      </ul>

      <div className="sidebar-footer">
        <div className="muted small">Colima profile</div>
        {instances.length > 1 ? (
          <select value={profile} onChange={(e) => onProfileChange(e.target.value)}>
            {instances.map((i) => (
              <option key={i.name} value={i.name}>
                {i.name} ({i.status})
              </option>
            ))}
          </select>
        ) : (
          <div className="strong">{profile}</div>
        )}
        <div className="small">
          <span className={running ? "dot dot-green" : "dot dot-grey"} />
          {current ? current.status : "Unknown"}
        </div>
      </div>
    </nav>
  );
}
