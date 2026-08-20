"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useSession } from "next-auth/react";
import { Menu, X } from "lucide-react";
import { SidebarContent } from "@/components/nav/SidebarContent";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { BrandLockup } from "@/components/nav/BrandLockup";

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const { data: session } = useSession();
  const initial = session?.user?.name?.trim()?.[0]?.toUpperCase() ?? "?";

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-[var(--z-sidebar)] grid h-14 grid-cols-3 items-center border-b border-ink/10 bg-sidebar px-3 md:hidden">
        <div className="flex justify-self-start">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
            className="rounded-brand p-2 text-ink hover:bg-primary/10"
          >
            <Menu size={20} />
          </button>
        </div>
        <Link href="/dashboard" className="flex justify-self-center">
          <BrandLockup markSize="h-7 w-7" textSize="text-base" />
        </Link>
        <div className="flex items-center gap-1 justify-self-end">
          <NotificationBell variant="mobile" />
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
            {initial}
          </span>
        </div>
      </header>

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              key="backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setOpen(false)}
              aria-hidden
              className="fixed inset-0 z-[var(--z-drawer-backdrop)] bg-ink/40 backdrop-blur-sm md:hidden"
            />
            <motion.div
              key="drawer"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
              // No overflow-y here: the drawer is a fixed-height column and
              // SidebarContent's nav region does the scrolling, so the user
              // card stays pinned instead of scrolling away with the list.
              className="fixed left-0 top-0 z-[var(--z-drawer)] flex h-[100dvh] w-72 max-w-[85vw] flex-col overflow-hidden bg-sidebar px-3 py-5 shadow-xl md:hidden"
            >
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
                className="absolute right-3 top-5 rounded-brand p-1.5 text-ink-secondary hover:bg-primary/10"
              >
                <X size={18} />
              </button>
              <SidebarContent
                pillLayoutId="sidebar-active-pill-mobile"
                showBell={false}
                onNavigate={() => setOpen(false)}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
