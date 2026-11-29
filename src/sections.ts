// The top-level areas of the app, shown in the sidebar.
// Adding a section here adds it to the sidebar automatically.

export type SectionId =
  | "dashboard"
  | "containers"
  | "images"
  | "volumes"
  | "networks"
  | "colima";

export interface Section {
  id: SectionId;
  label: string;
  icon: string; // a single glyph for now; swap for an icon set later
  description: string; // placeholder text until the real view exists
}

export const SECTIONS: Section[] = [
  { id: "dashboard", label: "Dashboard", icon: "◧", description: "Overview of the Colima VM, resource usage and running containers." },
  { id: "containers", label: "Containers", icon: "▣", description: "List, start, stop, inspect and view logs of containers." },
  { id: "images", label: "Images", icon: "◫", description: "Local images, their sizes, and pull/remove actions." },
  { id: "volumes", label: "Volumes", icon: "◉", description: "Named volumes and which containers use them." },
  { id: "networks", label: "Networks", icon: "⌘", description: "Docker networks and connected containers." },
  { id: "colima", label: "Colima", icon: "⚙", description: "Start/stop the Colima VM and view its CPU, memory and disk settings." },
];
