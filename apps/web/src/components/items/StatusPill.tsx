import {
  ITEM_STATUS_LABELS,
  type ItemStatusValue,
} from "@/lib/item-status";

/**
 * Item status pill (BRAND §2 semantic status colors, §5). Pure, render-only —
 * usable in both server and client components. The status→color mapping uses the
 * `--color-status-*` design tokens declared in `globals.css`.
 */

const STATUS_CLASSES: Record<ItemStatusValue, string> = {
  AVAILABLE: "bg-status-available-bg text-status-available-text",
  PENDING_CLAIM: "bg-status-pending-bg text-status-pending-text",
  RETURNED: "bg-status-returned-bg text-status-returned-text",
  DISPOSED: "bg-status-archived-bg text-status-archived-text",
  ARCHIVED: "bg-status-archived-bg text-status-archived-text",
};

const STATUS_ICONS: Record<ItemStatusValue, string> = {
  AVAILABLE: "check_circle",
  PENDING_CLAIM: "hourglass_top",
  RETURNED: "assignment_turned_in",
  DISPOSED: "delete_sweep",
  ARCHIVED: "inventory_2",
};

export default function StatusPill({
  status,
  className = "",
}: {
  status: ItemStatusValue;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${STATUS_CLASSES[status]} ${className}`}
    >
      <span className="material-symbols-outlined text-[14px]" aria-hidden>
        {STATUS_ICONS[status]}
      </span>
      {ITEM_STATUS_LABELS[status]}
    </span>
  );
}
