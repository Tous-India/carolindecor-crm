import { SidebarContent } from "@/components/nav/SidebarContent";

export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-[var(--z-sidebar)] hidden w-64 bg-sidebar px-3 py-5 md:flex">
      <SidebarContent pillLayoutId="sidebar-active-pill-desktop" />
    </aside>
  );
}
