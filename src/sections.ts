import { Box, HardDrive, Layers, LayoutDashboard, LucideIcon, Network, Server } from "lucide-react";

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
  icon: LucideIcon;
}

export const SECTIONS: Section[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "containers", label: "Containers", icon: Box },
  { id: "images", label: "Images", icon: Layers },
  { id: "volumes", label: "Volumes", icon: HardDrive },
  { id: "networks", label: "Networks", icon: Network },
  { id: "colima", label: "Colima", icon: Server },
];
