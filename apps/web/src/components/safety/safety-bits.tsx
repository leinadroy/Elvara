import Link from "next/link";
import type { ReactNode } from "react";
import {
  COUNSELING_APPOINTMENT_STATUS_LABELS,
  COUNSELING_REQUEST_STATUS_LABELS,
  EMERGENCY_KIND_LABELS,
  EMERGENCY_STATUS_LABELS,
  REPORTER_STATUS_LABELS,
  SAFETY_CASE_STATUS_LABELS,
  SAFETY_URGENCY_LABELS,
  type CounselingAppointmentStatus,
  type CounselingRequestStatus,
  type EmergencyStatus,
  type EmergencyView,
  type MaskedCount,
  type ReporterStatus,
  type SafetyAttachmentView,
  type SafetyCaseStatus,
  type SafetyMessageView,
  type SafetyUrgency,
} from "@smart-school/contracts";
import { formatDateTime } from "@/lib/format";

type Tone = "neutral" | "info" | "warn" | "danger" | "ok";
const TONE: Record<Tone, string> = {
  neutral: "border-border bg-muted text-foreground",
  info: "border-primary/30 bg-primary/10 text-foreground",
  warn: "border-amber-500/40 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  danger: "border-destructive/40 bg-destructive/10 text-destructive",
  ok: "border-emerald-600/30 bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
};

export function Pill({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${TONE[tone]}`}>{children}</span>;
}

const REPORTER_TONE: Record<ReporterStatus, Tone> = { RECEIVED: "info", HANDLING: "info", NEED_INFO: "warn", DONE: "ok" };
export const ReporterStatusPill = ({ s }: { s: ReporterStatus }) => <Pill tone={REPORTER_TONE[s]}>{REPORTER_STATUS_LABELS[s]}</Pill>;

const URGENCY_TONE: Record<SafetyUrgency, Tone> = { LOW: "neutral", MEDIUM: "info", HIGH: "warn", CRITICAL: "danger" };
export const UrgencyPill = ({ u }: { u: SafetyUrgency }) => <Pill tone={URGENCY_TONE[u]}>Urgensi {SAFETY_URGENCY_LABELS[u].toLowerCase()}</Pill>;

const CASE_TONE: Record<SafetyCaseStatus, Tone> = { ASSIGNED: "warn", IN_PROGRESS: "info", MONITORING: "neutral", CLOSED: "ok" };
export const CaseStatusPill = ({ s }: { s: SafetyCaseStatus }) => <Pill tone={CASE_TONE[s]}>{SAFETY_CASE_STATUS_LABELS[s]}</Pill>;

const SOS_TONE: Record<EmergencyStatus, Tone> = { SENT: "danger", ACKNOWLEDGED: "warn", RESPONDING: "info", RESOLVED: "ok", CANCELLED: "neutral" };
export const SosStatusPill = ({ s }: { s: EmergencyStatus }) => <Pill tone={SOS_TONE[s]}>{EMERGENCY_STATUS_LABELS[s]}</Pill>;

const CR_TONE: Record<CounselingRequestStatus, Tone> = { REQUESTED: "warn", SCHEDULED: "info", DONE: "ok", DECLINED: "neutral", CANCELLED: "neutral" };
export const CounselingStatusPill = ({ s }: { s: CounselingRequestStatus }) => <Pill tone={CR_TONE[s]}>{COUNSELING_REQUEST_STATUS_LABELS[s]}</Pill>;
export const AppointmentStatusPill = ({ s }: { s: CounselingAppointmentStatus }) => <Pill tone={s === "SCHEDULED" ? "info" : s === "DONE" ? "ok" : "neutral"}>{COUNSELING_APPOINTMENT_STATUS_LABELS[s]}</Pill>;

export const DrillPill = () => <Pill tone="warn">LATIHAN</Pill>;

/** Kotak keterangan kerahasiaan; tampil di halaman yang memuat isi laporan. */
export function ConfidentialNote({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-[var(--module)]/30 bg-[var(--module-tint)] px-3 py-2 text-sm">{children}</p>;
}

/** Nomor bantuan sekolah, ditampilkan apa adanya (baris baru dipertahankan). */
export function HelpContacts({ contacts, title = "Nomor bantuan sekolah" }: { contacts: string | null; title?: string }) {
  if (!contacts) return null;
  return (
    <section aria-label={title} className="rounded-xl border-2 border-destructive/40 bg-destructive/5 p-4">
      <h2 className="text-base font-bold text-destructive">{title}</h2>
      <p className="mt-1 whitespace-pre-line text-base">{contacts}</p>
    </section>
  );
}

export function Messages({ messages, empty = "Belum ada pesan." }: { messages: SafetyMessageView[]; empty?: string }) {
  if (!messages.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="flex flex-col gap-2">
      {messages.map((m) => (
        <li key={m.id} className={`max-w-[90%] rounded-xl border px-3 py-2 text-sm ${m.fromReporter ? "self-end bg-muted" : "self-start bg-[var(--module-tint)]"}`}>
          <p className="text-xs text-muted-foreground">
            {m.authorName} · {formatDateTime(m.createdAt)}
            {m.requestsInfo && <> · <strong className="text-foreground">meminta informasi</strong></>}
          </p>
          <p className="whitespace-pre-line">{m.body}</p>
        </li>
      ))}
    </ol>
  );
}

export function Attachments({ items }: { items: SafetyAttachmentView[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Tidak ada lampiran.</p>;
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {items.map((a) => (
        <li key={a.id}>
          <a href={`/api/v1/safety/attachments/${a.id}/content`} className="text-primary underline">{a.fileName}</a>
          <span className="text-muted-foreground"> · {Math.max(1, Math.round(a.sizeBytes / 1024))} KB · {formatDateTime(a.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function SosCard({ e, href }: { e: EmergencyView; href: string }) {
  return (
    <li>
      <Link href={href} className={`flex flex-col gap-1 rounded-xl border p-3 hover:bg-muted ${e.status === "SENT" ? "border-destructive/50 bg-destructive/5" : ""}`}>
        <span className="flex flex-wrap items-center gap-2">
          <strong>{e.requestNo}</strong>
          <SosStatusPill s={e.status} />
          {e.drill && <DrillPill />}
          {e.escalated && e.status === "SENT" && <Pill tone="danger">Dieskalasi</Pill>}
          {e.cancelRequestedAt && <Pill tone="neutral">Pengirim minta batal</Pill>}
        </span>
        <span className="text-sm">{EMERGENCY_KIND_LABELS[e.kind]} · {[e.building, e.placeText].filter(Boolean).join(", ") || "Tempat tidak diisi"}</span>
        <span className="text-xs text-muted-foreground">
          {e.requester ? `${e.requester.name}${e.requester.classCode ? ` (${e.requester.classCode})` : ""} · ` : ""}
          {formatDateTime(e.createdAt)}
          {e.acknowledgedBy ? ` · diakui ${e.acknowledgedBy}` : ""}
        </span>
      </Link>
    </li>
  );
}

/** Angka agregat; "< 5" ditampilkan apa adanya. */
export const Count = ({ v }: { v: MaskedCount }) => <>{v}</>;
