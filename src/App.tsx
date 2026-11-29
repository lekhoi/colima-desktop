import { useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { SECTIONS, SectionId } from "./sections";
import "./App.css";

// App shell: sidebar on the left, the selected section on the right.
// Each section is a placeholder until step 2 wires up real data.
function App() {
  const [active, setActive] = useState<SectionId>("dashboard");
  const section = SECTIONS.find((s) => s.id === active)!;

  return (
    <div className="shell">
      <Sidebar active={active} onSelect={setActive} />
      <main className="content">
        <header className="content-header">
          <h1>{section.label}</h1>
        </header>
        <div className="placeholder">
          <p>{section.description}</p>
          <p className="muted">Coming soon.</p>
        </div>
      </main>
    </div>
  );
}

export default App;
