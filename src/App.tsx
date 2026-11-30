import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { colimaInstances } from "./api";
import { FeedbackProvider } from "./components/Feedback";
import { Modal } from "./components/Modal";
import { SetupWizard } from "./components/SetupWizard";
import { Sidebar } from "./components/Sidebar";
import { usePolling } from "./hooks/usePolling";
import { SectionId } from "./sections";
import { ColimaView } from "./views/ColimaView";
import { ContainersView } from "./views/ContainersView";
import { DashboardView } from "./views/DashboardView";
import { ImagesView } from "./views/ImagesView";
import { NetworksView } from "./views/NetworksView";
import { SettingsView } from "./views/SettingsView";
import { VolumesView } from "./views/VolumesView";
import "./App.css";

/**
 * App shell: sidebar on the left, the selected section on the right.
 *
 * App also owns the "active Colima profile": which Colima VM's Docker engine
 * the Docker pages read from. Unless you pick one in the sidebar, it's the
 * first running instance (usually "default").
 */
function App() {
  const [active, setActive] = useState<SectionId>("dashboard");
  // Container whose details page is open. Lives here (not in ContainersView)
  // so a sidebar click can always take you back to a section's main list.
  const [openContainer, setOpenContainer] = useState<string>();

  const navigate = (section: SectionId) => {
    setActive(section);
    setOpenContainer(undefined);
  };

  // Cmd+[ goes back from a container's page to the list, like in Finder.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === "[") setOpenContainer(undefined);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [chosenProfile, setChosenProfile] = useState<string>();

  // When the app quits it first stops its own Colima VM (see lib.rs); the
  // Rust side sends "quitting" so we can say why it takes a few seconds.
  const [quitting, setQuitting] = useState(false);
  useEffect(() => {
    const off = listen("quitting", () => setQuitting(true));
    return () => void off.then((f) => f());
  }, []);

  // Colima instances are needed by the sidebar, Dashboard and Colima page.
  const instances = usePolling(colimaInstances, 10000);
  const list = instances.data ?? [];
  const profile =
    chosenProfile ?? list.find((i) => i.status.toLowerCase() === "running")?.name ?? list[0]?.name ?? "default";
  const instance = list.find((i) => i.name === profile);

  return (
    // FeedbackProvider gives every page toasts and confirmation dialogs.
    <FeedbackProvider>
      <div className="shell">
        <Sidebar
          active={active}
          onSelect={navigate}
          instances={list}
          profile={profile}
          onProfileChange={setChosenProfile}
        />
        <main className="content">
          {/* `key={profile}` resets a page's state when the profile changes. */}
          {active === "dashboard" && <DashboardView key={profile} profile={profile} instance={instance} />}
          {active === "containers" && (
            <ContainersView key={profile} profile={profile} selected={openContainer} setSelected={setOpenContainer} />
          )}
          {active === "images" && <ImagesView key={profile} profile={profile} />}
          {active === "volumes" && <VolumesView key={profile} profile={profile} />}
          {active === "networks" && <NetworksView key={profile} profile={profile} />}
          {active === "colima" && <ColimaView instances={instances} />}
          {active === "settings" && <SettingsView />}
        </main>
        {/* First-run setup; shows nothing once Colima is set up. */}
        <SetupWizard onDone={instances.refresh} />
        {quitting && (
          <Modal title="Stopping Colima…" actions={null}>
            <p>Shutting down the Colima VM so nothing keeps running after Colima Desktop quits.</p>
            <p className="muted small">To keep Docker running after quitting, change this in Settings.</p>
          </Modal>
        )}
      </div>
    </FeedbackProvider>
  );
}

export default App;
