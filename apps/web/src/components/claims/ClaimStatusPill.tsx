import { CLAIM_STATUS_LABELS, type ClaimStatusValue } from "@/lib/claim-status";

/**
 * Claim status pill (BRAND §2/§5; issue #11). Pure/render-only. Colors drawn from
 * the semantic status tokens in `globals.css`.
 */
const CLASSES: Record<ClaimStatusValue, string> = {
  INITIATED: "bg-status-pending-bg text-status-pending-text",
  VERIFIED: "bg-status-available-bg text-status-available-text",
  APPROVED: "bg-status-available-bg text-status-available-text",
  COLLECTED: "bg-status-returned-bg text-status-returned-text",
  REJECTED: "bg-error-container text-on-error-container",
  EXPIRED: "bg-status-archived-bg text-status-archived-text",
};

const ICONS: Record<ClaimStatusValue, string> = {
  INITIATED: "hourglass_top",
  VERIFIED: "fact_check",
  APPROVED: "task_alt",
  COLLECTED: "inventory",
  REJECTED: "cancel",
  EXPIRED: "timer_off",
};

export default function ClaimStatusPill({
  status,
  className = "",
}: {
  status: ClaimStatusValue;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${CLASSES[status]} ${className}`}
    >
      <span className="material-symbols-outlined text-[14px]" aria-hidden>
        {ICONS[status]}
      </span>
      {CLAIM_STATUS_LABELS[status]}
    </span>
  );
}
