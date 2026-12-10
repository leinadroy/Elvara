import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, LogIn, XCircle } from "lucide-react";
import { EXIT_PERMIT_STATUS_LABELS, EXIT_REASON_LABELS, VEHICLE_TYPE_LABELS, VISIT_STATUS_LABELS, type ExitPermitStatus, type ExitPermitView, type VisitStatus, type VisitView } from "@smart-school/contracts";
import { formatDate, formatDateTime } from "@/lib/format";

/** Status tidak hanya dengan warna: ikon dan teks selalu ada (PRD R4a kriteria 8). */
export function StatusPill({ tone, icon, children }: { tone: "ok" | "warn" | "muted" | "info"; icon: ReactNode; children: ReactNode }) {
  const cls = {
    ok: "border-emerald-600/40 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    warn: "border-primary/50 bg-accent text-accent-foreground",
    info: "border-sky-600/40 bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100",
    muted: "border-border bg-muted text-muted-foreground",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${cls}`}>{icon}{children}</span>;
}

const I = "size-3.5";

export function VisitStatusBadge({ status, overdue }: { status: VisitStatus; overdue?: boolean }) {
  if (status === "INSIDE" && overdue) return <StatusPill tone="warn" icon={<AlertTriangle className={I} aria-hidden="true" />}>Belum check-out</StatusPill>;
  const map: Record<VisitStatus, [Parameters<typeof StatusPill>[0]["tone"], ReactNode]> = {
    SCHEDULED: ["info", <Clock key="i" className={I} aria-hidden="true" />],
    INSIDE: ["ok", <LogIn key="i" className={I} aria-hidden="true" />],
    COMPLETED: ["muted", <CheckCircle2 key="i" className={I} aria-hidden="true" />],
    CANCELLED: ["muted", <XCircle key="i" className={I} aria-hidden="true" />],
    NO_SHOW: ["muted", <CircleDashed key="i" className={I} aria-hidden="true" />],
  };
  const [tone, icon] = map[status];
  return <StatusPill tone={tone} icon={icon}>{VISIT_STATUS_LABELS[status]}</StatusPill>;
}

export function PermitStatusBadge({ status }: { status: ExitPermitStatus }) {
  const map: Record<ExitPermitStatus, [Parameters<typeof StatusPill>[0]["tone"], ReactNode]> = {
    SUBMITTED: ["info", <Clock key="i" className={I} aria-hidden="true" />],
    APPROVED: ["ok", <CheckCircle2 key="i" className={I} aria-hidden="true" />],
    REJECTED: ["muted", <XCircle key="i" className={I} aria-hidden="true" />],
    CANCELLED: ["muted", <XCircle key="i" className={I} aria-hidden="true" />],
    RELEASED: ["muted", <CheckCircle2 key="i" className={I} aria-hidden="true" />],
    NEEDS_REVIEW: ["warn", <AlertTriangle key="i" className={I} aria-hidden="true" />],
    EXPIRED: ["muted", <CircleDashed key="i" className={I} aria-hidden="true" />],
  };
  const [tone, icon] = map[status];
  return <StatusPill tone={tone} icon={icon}>{EXIT_PERMIT_STATUS_LABELS[status]}</StatusPill>;
}

const time = (iso: string) => new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(iso));

/** Kartu kunjungan untuk layar tablet/ponsel: satu kolom, tanpa tabel. `actions` = tombol petugas/host. */
export function VisitCard({ v, actions, showDate }: { v: VisitView; actions?: ReactNode; showDate?: boolean }) {
  return (
    <li className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold">{v.visitor.fullName}</p>
          <p className="text-sm text-muted-foreground">{[v.visitor.organization, v.visitor.phone].filter(Boolean).join(" · ") || "—"}</p>
        </div>
        <VisitStatusBadge status={v.status} overdue={v.overdue} />
      </div>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline text-muted-foreground">Menemui: </dt><dd className="inline">{v.host.name}</dd></div>
        <div><dt className="inline text-muted-foreground">Tujuan: </dt><dd className="inline">{v.building.name}{v.room ? ` · ${v.room.name}` : ""}</dd></div>
        <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Keperluan: </dt><dd className="inline">{v.purpose}</dd></div>
        <div><dt className="inline text-muted-foreground">Rencana: </dt><dd className="inline">{showDate ? `${formatDate(v.date)} ` : ""}{v.startTime}{v.endTime ? `–${v.endTime}` : ""}</dd></div>
        {v.badgeNo && <div><dt className="inline text-muted-foreground">Badge: </dt><dd className="inline font-medium">{v.badgeNo}</dd></div>}
        {v.checkIn && <div><dt className="inline text-muted-foreground">Masuk: </dt><dd className="inline">{time(v.checkIn.at)}{v.checkIn.post ? ` · ${v.checkIn.post}` : ""}</dd></div>}
        {v.checkOut && <div><dt className="inline text-muted-foreground">Keluar: </dt><dd className="inline">{time(v.checkOut.at)}{v.checkOut.post ? ` · ${v.checkOut.post}` : ""}</dd></div>}
        {v.cancelReason && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Dibatalkan: </dt><dd className="inline">{v.cancelReason}</dd></div>}
        {v.vehicle && <div><dt className="inline text-muted-foreground">Kendaraan: </dt><dd className="inline"><span className="font-mono">{v.vehicle.plate}</span> · {VEHICLE_TYPE_LABELS[v.vehicle.type]}{v.vehicle.status === "INSIDE" ? " (di dalam)" : " (sudah keluar)"}</dd></div>}
      </dl>
      {actions}
    </li>
  );
}

/** Kartu izin keluar. Untuk portal wali/siswa, catatan internal sudah dikosongkan API. */
export function PermitCard({ p, actions, showStudent = true }: { p: ExitPermitView; actions?: ReactNode; showStudent?: boolean }) {
  return (
    <li className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {showStudent && <p className="text-base font-semibold">{p.student.fullName} <span className="text-sm font-normal text-muted-foreground">· {p.student.classCode ?? "—"} · NIS {p.student.nis}</span></p>}
          <p className="text-sm">Keluar <span className="font-semibold">{formatDate(p.date)} pukul {p.plannedTime}</span></p>
        </div>
        <PermitStatusBadge status={p.status} />
      </div>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline text-muted-foreground">Alasan: </dt><dd className="inline">{EXIT_REASON_LABELS[p.reasonCategory]}{p.reasonNote ? ` (${p.reasonNote})` : ""}</dd></div>
        <div><dt className="inline text-muted-foreground">Penjemput: </dt><dd className="inline font-medium">{p.pickup.name}</dd><dd className="inline text-muted-foreground"> · {p.pickup.viaGuardianLink ? "wali tertaut, berhak jemput" : p.pickup.relation}</dd></div>
        {p.exitPost && <div><dt className="inline text-muted-foreground">Pos keluar: </dt><dd className="inline">{p.exitPost.name}</dd></div>}
        <div><dt className="inline text-muted-foreground">Diajukan: </dt><dd className="inline">{p.requestedBy.name}</dd></div>
        {p.decision && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">{p.status === "REJECTED" ? "Ditolak" : "Diputuskan"}: </dt><dd className="inline">{p.decision.by}, {formatDateTime(p.decision.at)}{p.decision.note ? ` · ${p.decision.note}` : ""}</dd></div>}
        {p.reviewNote && <div className="sm:col-span-2"><dt className="inline text-primary">Catatan pos: </dt><dd className="inline">{p.reviewNote}</dd></div>}
        {p.release && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Dilepas: </dt><dd className="inline">{formatDateTime(p.release.at)} · {p.release.post}{p.release.by ? ` · ${p.release.by}` : ""}{p.release.pickupDescription ? ` · ${p.release.pickupDescription}` : ""}</dd></div>}
        {p.cancelReason && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Dibatalkan: </dt><dd className="inline">{p.cancelReason}</dd></div>}
      </dl>
      {actions}
    </li>
  );
}

/** Keterangan tugas jaga petugas hari ini. */
export function DutyNotice({ duty }: { duty: { posts: { name: string; startTime: string; endTime: string; current: boolean }[]; activePostIds: string[]; coordinator: boolean } }) {
  if (duty.coordinator) return <p className="rounded-2xl border bg-card p-4 text-sm">Anda membuka halaman ini sebagai <span className="font-semibold">koordinator keamanan</span>: semua gedung dan pos dapat dilihat dan dioperasikan.</p>;
  if (!duty.posts.length) return <p role="status" className="flex items-center gap-2 rounded-2xl border border-primary/40 bg-accent p-4 text-sm text-accent-foreground"><AlertTriangle className="size-4 shrink-0" aria-hidden="true" />Anda tidak punya tugas jaga hari ini. Data hanya dapat dibaca.</p>;
  return (
    <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4 text-sm">
      <p className="font-semibold">{duty.activePostIds.length ? "Sedang bertugas" : "Tidak sedang bertugas"}</p>
      <ul className="flex flex-col gap-0.5">
        {duty.posts.map((p, i) => (
          <li key={i} className={p.current ? "font-medium" : "text-muted-foreground"}>{p.name} · {p.startTime}–{p.endTime}{p.current ? " (sekarang)" : ""}</li>
        ))}
      </ul>
      {!duty.activePostIds.length && <p className="text-xs text-muted-foreground">Check-in, check-out, dan pelepasan siswa hanya bisa dicatat saat tugas jaga berlangsung.</p>}
    </div>
  );
}
