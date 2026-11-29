import { SECTIONS, SectionId } from "../sections";

interface SidebarProps {
  active: SectionId;
  onSelect: (id: SectionId) => void;
}

// Left-hand navigation. It only reports which item was clicked;
// App decides what to show.
export function Sidebar({ active, onSelect }: SidebarProps) {
  return (
    <nav className="sidebar">
      <div className="sidebar-brand">Colima Desktop</div>
      <ul>
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <button
              className={s.id === active ? "nav-item active" : "nav-item"}
              onClick={() => onSelect(s.id)}
            >
              <span className="nav-icon" aria-hidden>{s.icon}</span>
              {s.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
