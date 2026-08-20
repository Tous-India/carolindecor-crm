import Link from "next/link";
import type { ReactNode } from "react";

export function EmptyState({
  title,
  description,
  actionHref,
  actionLabel,
  action,
}: {
  title: string;
  description?: string;
  actionHref?: string;
  actionLabel?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-brand border border-dashed border-ink/15 bg-white px-6 py-16 text-center">
      <p className="font-heading text-sm font-medium text-ink">{title}</p>
      {description && <p className="mt-1 text-sm text-ink-secondary">{description}</p>}
      {action}
      {actionHref && actionLabel && (
        <Link
          href={actionHref}
          className="mt-4 inline-flex items-center rounded-brand gradient-primary px-3.5 py-2 text-sm font-medium text-white shadow-sm"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
