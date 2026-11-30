import { Box, HardDrive, Layers, LayoutDashboard, LucideIcon, Network, Server, Settings } from "lucide-react";

// The top-level areas of the app, shown in the sidebar.
// Adding a section here adds it to the sidebar automatically.

export type SectionId =
  | "dashboard"
  | "containers"
  | "images"
  | "volumes"
  | "networks"
  | "colima"
  | "settings";

export interface Section {
  id: SectionId;
  label: string;
  icon: LucideIcon;
  /** Icon colour, a CSS colour variable defined in App.css. */
  color: string;
}

export const SECTIONS: Section[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, color: "var(--c-indigo)" },
  { id: "containers", label: "Containers", icon: Box, color: "var(--c-blue)" },
  { id: "images", label: "Images", icon: Layers, color: "var(--c-violet)" },
  { id: "volumes", label: "Volumes", icon: HardDrive, color: "var(--c-teal)" },
  { id: "networks", label: "Networks", icon: Network, color: "var(--c-cyan)" },
  { id: "colima", label: "Colima", icon: Server, color: "var(--c-green)" },
  { id: "settings", label: "Settings", icon: Settings, color: "var(--muted)" },
];
