"use client";

import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";

/**
 * Text search for the Leads and Customers lists.
 *
 * The search itself runs on the server (lib/search) — this is only the field.
 * It searches name, mobile and email, and works alongside the filters rather
 * than replacing them.
 */
export function SearchBox({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  return (
    <div className="relative w-full md:max-w-sm">
      <Search
        size={16}
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-secondary"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        maxLength={100}
        // type="search" keeps the right keyboard and Escape-to-clear, but
        // Chrome, Edge and Safari also draw their own clear (x) — a second one
        // beside ours. Hidden here; the button below is the only one.
        className="h-10 w-full rounded-brand border border-ink/10 bg-white pl-9 pr-9 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary md:h-9 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-brand p-1 text-ink-secondary hover:bg-sidebar hover:text-ink"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/** `value`, but only once it has stopped changing for `delayMs`. */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}
