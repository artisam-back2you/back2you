/**
 * Dashboard stat tile (BRAND §5 "stat tiles"). Pure, render-only. A large metric
 * with an icon chip and a label; `tone` selects an accent from the MD3 role
 * tokens so the four dashboard tiles read as one system.
 */

type Tone = "primary" | "available" | "pending" | "returned";

const TONE_CLASSES: Record<Tone, { chip: string; value: string }> = {
  primary: { chip: "bg-primary/10 text-primary", value: "text-on-surface" },
  available: {
    chip: "bg-status-available-bg text-status-available-text",
    value: "text-on-surface",
  },
  pending: {
    chip: "bg-status-pending-bg text-status-pending-text",
    value: "text-on-surface",
  },
  returned: {
    chip: "bg-status-returned-bg text-status-returned-text",
    value: "text-on-surface",
  },
};

export default function StatTile({
  label,
  value,
  icon,
  tone = "primary",
}: {
  label: string;
  value: number | string;
  icon: string;
  tone?: Tone;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <div className="flex items-center gap-stack-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
      <span
        className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${t.chip}`}
        aria-hidden
      >
        <span className="material-symbols-outlined">{icon}</span>
      </span>
      <div className="min-w-0">
        <div className={`text-2xl font-bold tracking-tight ${t.value}`}>
          {value}
        </div>
        <div className="truncate text-xs font-medium uppercase tracking-wide text-on-surface-variant">
          {label}
        </div>
      </div>
    </div>
  );
}
