import { STAGE_COLORS, type Stage } from "@/lib/constants";

export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <span
      className={`inline-flex items-center rounded-brand px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STAGE_COLORS[stage]}`}
    >
      {stage}
    </span>
  );
}
