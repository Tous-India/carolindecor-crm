import type { ReactNode } from "react";

const PASTELS = {
  mint: "bg-mint",
  peach: "bg-peach",
  sky: "bg-sky",
  blush: "bg-blush",
  butter: "bg-butter",
} as const;

export function Card({
  children,
  pastel,
  className = "",
  ...props
}: {
  children: ReactNode;
  pastel: keyof typeof PASTELS;
  className?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-brand p-4 text-ink shadow-sm transition-all duration-150 ease-out hover:-translate-y-0.5 hover:shadow-md ${PASTELS[pastel]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
