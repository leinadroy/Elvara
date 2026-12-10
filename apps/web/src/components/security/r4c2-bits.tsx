import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, BellRing, CheckCircle2, CircleDashed, Clock, FlaskConical, ShieldCheck, XCircle } from "lucide-react";
import {
  ALARM_KIND_LABELS,
  ALARM_OUTCOME_LABELS,
  ALARM_SOURCE_LABELS,
  ALARM_STATUS_LABELS,
  FOOTAGE_STATUS_LABELS,
  type AlarmView,
  type FootageRequestView,
  type FootageStatus,
} from "@smart-school/contracts";
import { formatDateTime } from "@/lib/format";
import { StatusPill } from "./security-bits";
import { AlarmActions } from "./r4c2-forms";

const I = "size-3.5";

export function AlarmStatusBadge({ a }: { a: Pick<AlarmView, "status" | "escalatedAt" | "outcome"> }) {
  if (a.status === "OPEN") return <StatusPill tone="warn" icon={<BellRing className={I} aria-hidden="true" />}>{ALARM_STATUS_LABELS.OPEN}{a.escalatedAt ? " · diteruskan ke kepala sekolah" : ""}</StatusPill>;
  if (a.status === "ACKNOWLEDGED") return <StatusPill tone="info" icon={<Clock className={I} aria-hidden="true" />}>{ALARM_STATUS_LABELS.ACKNOWLEDGED}</StatusPill>;
  return <StatusPill tone="muted" icon={<CheckCircle2 className={I} aria-hidden="true" />}>{ALARM_STATUS_LABELS.CLOSED}{a.outcome ? ` · ${ALARM_OUTCOME_LABELS[a.outcome]}` : ""}</StatusPill>;
}

export function TestBadge() {
  return <StatusPill tone="info" icon={<FlaskConical className={I} aria-hidden="true" />}>UJI</StatusPill>;
}

export function AlarmCard({ a }: { a: AlarmView }) {
  const where = a.accessPoint ? `${a.building.name} · ${a.accessPoint.code} ${a.accessPoint.name}` : a.building.name;
  return (
    <li className={`flex flex-col gap-2 rounded-2xl border bg-card p-4 ${a.status === "OPEN" && !a.isTest ? "border-primary/60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{ALARM_KIND_LABELS[a.kind]} · {where}</p>
          <p className="text-sm text-muted-foreground">
            {formatDateTime(a.receivedAt)} · {ALARM_SOURCE_LABELS[a.source]}{a.device ? ` (${a.device})` : ""}{a.reportedBy ? ` · dicatat ${a.reportedBy}` : ""}
          </p>
          {a.note && <p className="text-sm">{a.note}</p>}
        </div>
        <span className="flex flex-wrap gap-1">{a.isTest && <TestBadge />}<AlarmStatusBadge a={a} /></span>
      </div>
      {(a.acknowledgedBy || a.closedBy) && (
        <p className="text-sm text-muted-foreground">
          {a.acknowledgedBy && <>Diakui {a.acknowledgedBy}, {formatDateTime(a.acknowledgedAt)}. </>}
          {a.closedBy && <>Ditutup {a.closedBy}, {formatDateTime(a.closedAt)}{a.closeNote ? `: ${a.closeNote}` : "."}</>}
        </p>
      )}
      {a.incident && <p className="text-sm">Insiden: <Link href={`/security/incidents/${a.incident.id}`} className="text-primary underline">{a.incident.incidentNo}</Link></p>}
      {(a.can.acknowledge || a.can.close || a.can.incident) && <AlarmActions a={a} />}
    </li>
  );
}

export function FootageStatusBadge({ status }: { status: FootageStatus }) {
  const map: Record<FootageStatus, [Parameters<typeof StatusPill>[0]["tone"], ReactNode]> = {
    SUBMITTED: ["warn", <Clock key="i" className={I} aria-hidden="true" />],
    APPROVED: ["info", <AlertTriangle key="i" className={I} aria-hidden="true" />],
    REJECTED: ["muted", <XCircle key="i" className={I} aria-hidden="true" />],
    SECURED: ["ok", <ShieldCheck key="i" className={I} aria-hidden="true" />],
    CANCELLED: ["muted", <CircleDashed key="i" className={I} aria-hidden="true" />],
  };
  const [tone, icon] = map[status];
  return <StatusPill tone={tone} icon={icon}>{FOOTAGE_STATUS_LABELS[status]}</StatusPill>;
}

export function footageRange(r: Pick<FootageRequestView, "fromAt" | "toAt">) {
  return `${formatDateTime(r.fromAt)} – ${formatDateTime(r.toAt)}`;
}
