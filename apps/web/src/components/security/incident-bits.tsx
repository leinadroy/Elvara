import type { ReactNode } from "react";
import Link from "next/link";
import { AlertOctagon, AlertTriangle, CheckCircle2, CircleDot, Clock, Lock, RotateCcw, Siren, Wrench } from "lucide-react";
import {
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_LEVEL_LABELS,
  INCIDENT_STATUS_LABELS,
  VEHICLE_CATEGORY_LABELS,
  VEHICLE_TYPE_LABELS,
  type IncidentLevel,
  type IncidentListItem,
  type IncidentStatus,
  type VehicleVisitView,
} from "@smart-school/contracts";
import { formatDateTime } from "@/lib/format";

/** Status/tingkat tidak hanya dengan warna: ikon dan teks selalu ada. */
function Pill({ tone, icon, children }: { tone: "ok" | "warn" | "danger" | "muted" | "info"; icon: ReactNode; children: ReactNode }) {
  const cls = {
    ok: "border-emerald-600/40 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    warn: "border-primary/50 bg-accent text-accent-foreground",
    danger: "border-destructive/60 bg-destructive/10 text-destructive",
    info: "border-sky-600/40 bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100",
    muted: "border-border bg-muted text-muted-foreground",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${cls}`}>{icon}{children}</span>;
}
const I = "size-3.5";

export function IncidentLevelBadge({ level }: { level: IncidentLevel }) {
  const map: Record<IncidentLevel, [Parameters<typeof Pill>[0]["tone"], ReactNode]> = {
    LOW: ["muted", <CircleDot key="i" className={I} aria-hidden="true" />],
    MEDIUM: ["info", <AlertTriangle key="i" className={I} aria-hidden="true" />],
    HIGH: ["warn", <AlertOctagon key="i" className={I} aria-hidden="true" />],
    EMERGENCY: ["danger", <Siren key="i" className={I} aria-hidden="true" />],
  };
  const [tone, icon] = map[level];
  return <Pill tone={tone} icon={icon}>{INCIDENT_LEVEL_LABELS[level]}</Pill>;
}

export function IncidentStatusBadge({ status, overdue }: { status: IncidentStatus; overdue?: boolean }) {
  if (overdue) return <Pill tone="warn" icon={<Clock className={I} aria-hidden="true" />}>{INCIDENT_STATUS_LABELS[status]}, lewat target</Pill>;
  const map: Record<IncidentStatus, [Parameters<typeof Pill>[0]["tone"], ReactNode]> = {
    REPORTED: ["info", <Clock key="i" className={I} aria-hidden="true" />],
    TRIAGED: ["info", <CircleDot key="i" className={I} aria-hidden="true" />],
    IN_PROGRESS: ["warn", <Wrench key="i" className={I} aria-hidden="true" />],
    RESOLVED: ["ok", <CheckCircle2 key="i" className={I} aria-hidden="true" />],
    REOPENED: ["warn", <RotateCcw key="i" className={I} aria-hidden="true" />],
  };
  const [tone, icon] = map[status];
  return <Pill tone={tone} icon={icon}>{INCIDENT_STATUS_LABELS[status]}</Pill>;
}

export function ReferralBadge() {
  return <Pill tone="muted" icon={<Lock className={I} aria-hidden="true" />}>Rujukan keselamatan siswa</Pill>;
}

export const incidentPlace = (i: Pick<IncidentListItem, "room" | "building" | "locationNote">) =>
  [i.room ? `${i.room.code} ${i.room.name}` : null, i.building?.name ?? null, i.locationNote].filter(Boolean).join(", ") || "—";

/** Kartu insiden untuk daftar dan beranda: satu kolom, ramah tablet/ponsel. */
export function IncidentCard({ i }: { i: IncidentListItem }) {
  return (
    <li className="rounded-2xl border bg-card">
      <Link href={`/security/incidents/${i.id}`} className="flex flex-col gap-2 p-4 hover:bg-muted/40">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-mono text-muted-foreground">{i.incidentNo} · {INCIDENT_CATEGORY_LABELS[i.category]}</p>
            <p className="text-base font-semibold">{i.title ?? "Rincian dibatasi"}</p>
          </div>
          <span className="flex flex-wrap gap-1">
            <IncidentLevelBadge level={i.level} />
            <IncidentStatusBadge status={i.status} overdue={i.overdue} />
          </span>
        </div>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline text-muted-foreground">Lokasi: </dt><dd className="inline">{incidentPlace(i)}</dd></div>
          <div><dt className="inline text-muted-foreground">Kejadian: </dt><dd className="inline">{formatDateTime(i.occurredAt)}</dd></div>
          <div><dt className="inline text-muted-foreground">Pelapor: </dt><dd className="inline">{i.reporter}</dd></div>
          <div><dt className="inline text-muted-foreground">Penangan: </dt><dd className="inline">{i.handler?.name ?? "Belum ditugaskan"}</dd></div>
        </dl>
        {i.referral && <span><ReferralBadge /></span>}
      </Link>
    </li>
  );
}

const time = (iso: string) => new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(iso));

/** Kartu kendaraan di dalam. `actions` = tombol catat keluar. */
export function VehicleCard({ v, actions }: { v: VehicleVisitView; actions?: ReactNode }) {
  return (
    <li className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-lg font-semibold tracking-wide">{v.plate}</p>
          <p className="text-sm text-muted-foreground">{VEHICLE_TYPE_LABELS[v.type]} · {VEHICLE_CATEGORY_LABELS[v.category]}{v.driverName ? ` · ${v.driverName}` : ""}</p>
        </div>
        {v.notExited ? (
          <Pill tone="warn" icon={<AlertTriangle className={I} aria-hidden="true" />}>Belum keluar saat pos tutup</Pill>
        ) : v.status === "INSIDE" ? (
          <Pill tone="ok" icon={<CircleDot className={I} aria-hidden="true" />}>Di dalam</Pill>
        ) : (
          <Pill tone="muted" icon={<CheckCircle2 className={I} aria-hidden="true" />}>Keluar</Pill>
        )}
      </div>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline text-muted-foreground">Parkir: </dt><dd className="inline">{v.building.name}{v.parkingArea ? ` · ${v.parkingArea.name}` : ""}</dd></div>
        {v.visit && <div><dt className="inline text-muted-foreground">Tamu: </dt><dd className="inline">{v.visit.visitorName}</dd></div>}
        {v.purpose && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Keperluan: </dt><dd className="inline">{v.purpose}</dd></div>}
        <div><dt className="inline text-muted-foreground">Masuk: </dt><dd className="inline">{time(v.entry.at)}{v.entry.post ? ` · ${v.entry.post}` : ""}</dd></div>
        {v.exit && <div><dt className="inline text-muted-foreground">Keluar: </dt><dd className="inline">{time(v.exit.at)}{v.exit.post ? ` · ${v.exit.post}` : ""}</dd></div>}
      </dl>
      {actions}
    </li>
  );
}
