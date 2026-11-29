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
}

export const SECTIONS: Section[] = [
  { id: "dashboard", label: "Dashboard", icon: "◧" },
  { id: "containers", label: "Containers", icon: "▣" },
  { id: "images", label: "Images", icon: "◫" },
  { id: "volumes", label: "Volumes", icon: "◉" },
  { id: "networks", label: "Networks", icon: "⌘" },
  { id: "colima", label: "Colima", icon: "⚙" },
];
