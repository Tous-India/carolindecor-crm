import type { LucideIcon } from "lucide-react";

/** Shared card shell so every Settings block reads the same. */
export function SettingsSection({
  title,
  description,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  description?: string;
  icon: LucideIcon;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-brand border border-ink/5 bg-white p-4 shadow-sm md:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-brand bg-primary/10 text-primary">
          <Icon size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-sm font-semibold text-ink">{title}</h2>
          {description && (
            <p className="mt-0.5 text-xs text-ink-secondary">{description}</p>
          )}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Inline success/error line used by every section's save action. */
export function StatusLine({
  error,
  success,
}: {
  error?: string | null;
  success?: string | null;
}) {
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (success) return <p className="text-sm text-success">{success}</p>;
  return null;
}

export const inputClass =
  "block w-full rounded-brand border border-ink/10 px-3 py-2 text-sm shadow-sm transition-shadow focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25";

export const primaryButtonClass =
  "rounded-brand gradient-primary px-4 py-2 text-sm font-medium text-white shadow-sm";

export const secondaryButtonClass =
  "rounded-brand border border-ink/10 bg-white px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-sidebar/70 disabled:opacity-60";
