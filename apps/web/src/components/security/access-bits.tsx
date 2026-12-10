import { AlertTriangle, Ban, CheckCircle2, CircleDashed, Clock, HelpCircle, ShieldCheck, ShieldX } from "lucide-react";
import { ACCESS_DECISION_LABELS, ACCESS_OUTCOME_LABELS, ACCESS_SUBJECT_KIND_LABELS, CREDENTIAL_STATUS_LABELS, type AccessDecision, type AccessOutcome, type CredentialStatus, type PrintableCard } from "@smart-school/contracts";
import { CardQr } from "./access-forms";
import { StatusPill } from "./security-bits";

const I = "size-3.5";

/** Keputusan gerbang: ikon dan teks, tidak hanya warna. */
export function AccessDecisionBadge({ decision, review }: { decision: AccessDecision; review?: { outcome: AccessOutcome } | null }) {
  if (review) {
    return review.outcome === "ALLOWED"
      ? <StatusPill tone="ok" icon={<ShieldCheck className={I} aria-hidden="true" />}>{ACCESS_OUTCOME_LABELS.ALLOWED}</StatusPill>
      : <StatusPill tone="warn" icon={<ShieldX className={I} aria-hidden="true" />}>{ACCESS_OUTCOME_LABELS.DENIED}</StatusPill>;
  }
  const map = {
    GRANTED: ["ok", <CheckCircle2 key="i" className={I} aria-hidden="true" />],
    CHECK: ["info", <HelpCircle key="i" className={I} aria-hidden="true" />],
    OUT_OF_HOURS: ["warn", <Clock key="i" className={I} aria-hidden="true" />],
    EXPIRED: ["warn", <CircleDashed key="i" className={I} aria-hidden="true" />],
    REVOKED: ["warn", <Ban key="i" className={I} aria-hidden="true" />],
    UNKNOWN: ["warn", <AlertTriangle key="i" className={I} aria-hidden="true" />],
  } as const;
  const [tone, icon] = map[decision];
  return <StatusPill tone={tone} icon={icon}>{ACCESS_DECISION_LABELS[decision]}</StatusPill>;
}

export function CardStatusBadge({ status }: { status: CredentialStatus | null }) {
  if (!status) return <StatusPill tone="muted" icon={<CircleDashed className={I} aria-hidden="true" />}>Belum ada kartu</StatusPill>;
  if (status === "ACTIVE") return <StatusPill tone="ok" icon={<CheckCircle2 className={I} aria-hidden="true" />}>{CREDENTIAL_STATUS_LABELS.ACTIVE}</StatusPill>;
  return <StatusPill tone="warn" icon={<Ban className={I} aria-hidden="true" />}>{CREDENTIAL_STATUS_LABELS[status]}</StatusPill>;
}

/** Satu kartu ukuran KTP/ID-1 (85,6 × 54 mm). */
export function AccessCardFace({ c }: { c: PrintableCard }) {
  return (
    <div className="flex h-[54mm] w-[85.6mm] break-inside-avoid overflow-hidden rounded-[3mm] border bg-white text-black">
      <div className="flex w-[34mm] items-center justify-center p-[2mm]"><CardQr value={c.qr} size={112} /></div>
      <div className="flex flex-1 flex-col justify-between py-[3mm] pr-[3mm]">
        <div>
          <p className="text-[8pt] font-semibold uppercase tracking-wide text-primary">Kartu akses</p>
          <p className="mt-1 text-[11pt] font-semibold leading-tight">{c.name}</p>
          <p className="text-[8pt]">{ACCESS_SUBJECT_KIND_LABELS[c.kind]}{c.unit ? ` · ${c.unit}` : ""}</p>
          {c.number && <p className="text-[8pt]">No. {c.number}</p>}
        </div>
        <p className="font-mono text-[7pt] leading-snug">{c.code}</p>
      </div>
    </div>
  );
}

