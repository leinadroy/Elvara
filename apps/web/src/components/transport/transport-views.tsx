import Link from "next/link";
import {
  DIRECTION_LABELS,
  RIDER_STATUS_LABELS,
  STOP_PROPOSAL_STATUS_LABELS,
  TRANSPORT_ENROLLMENT_STATUS_LABELS,
  TRIP_DIRECTION_LABELS,
  TRIP_STATUS_LABELS,
  WEEKDAY_LABELS,
  type MyTransport,
  type TransportEnrollmentStatus,
  type TransportEnrollmentView,
  type TransportOptions,
  type TripStatus,
  type TripView,
} from "@smart-school/contracts";
import { ApiErrorState, EmptyState } from "@/components/page-states";
import { Section, StatusPill, type Tone } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";
import { ApplyForm, ChangeRequest, EndEnrollment, MuteToggle, SkipForm, StopProposalForm, UndoSkip } from "./transport-forms";

const TRIP_TONE: Record<TripStatus, Tone> = { SCHEDULED: "module", DEPARTED: "warn", COMPLETED: "ok", CANCELLED: "muted" };
const ENR_TONE: Record<TransportEnrollmentStatus, Tone> = { APPLIED: "warn", ACCEPTED: "ok", WAITLISTED: "module", REJECTED: "bad", ENDED: "muted", CANCELLED: "muted" };

export const todayJakarta = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());

export function TripStatusPill({ t }: { t: Pick<TripView, "status" | "delayMinutes"> }) {
  return (
    <span className="flex flex-wrap gap-1">
      <StatusPill tone={TRIP_TONE[t.status]}>{TRIP_STATUS_LABELS[t.status]}</StatusPill>
      {t.delayMinutes && t.status !== "COMPLETED" && t.status !== "CANCELLED" ? <StatusPill tone="bad">Terlambat ±{t.delayMinutes} mnt</StatusPill> : null}
    </span>
  );
}

export function EnrollmentStatusPill({ status }: { status: TransportEnrollmentStatus }) {
  return <StatusPill tone={ENR_TONE[status]}>{TRANSPORT_ENROLLMENT_STATUS_LABELS[status]}</StatusPill>;
}

export const days = (w: number[]) => (w.length === 5 && [1, 2, 3, 4, 5].every((d) => w.includes(d)) ? "Senin–Jumat" : w.map((d) => WEEKDAY_LABELS[d]?.slice(0, 3)).join(", "));

export function enrollmentLine(e: TransportEnrollmentView) {
  return `${e.route.code} · ${DIRECTION_LABELS[e.direction]} · ${e.pickupStop ? `naik ${e.pickupStop.name}` : ""}${e.pickupStop && e.dropoffStop ? " · " : ""}${e.dropoffStop ? `turun ${e.dropoffStop.name}` : ""} · ${days(e.weekdays)} · mulai ${e.startDate}${e.endDate ? ` s.d. ${e.endDate}` : ""}`;
}

export function TripCard({ t }: { t: TripView }) {
  const c = t.counts;
  return (
    <li>
      <Link href={`/transport/trips/${t.id}`} className="flex flex-col gap-2 rounded-2xl border bg-card p-4 hover:border-primary">
        <span className="flex flex-wrap items-start justify-between gap-2">
          <span className="flex flex-col">
            <span className="text-lg font-semibold">{t.route.code} · {TRIP_DIRECTION_LABELS[t.direction]} <span className="font-normal text-muted-foreground">{t.firstTime}–{t.lastTime}</span></span>
            <span className="text-sm text-muted-foreground">{t.route.name} · {t.vehicle ? `${t.vehicle.label} (${t.vehicle.plate})` : "Kendaraan belum ditentukan"} · {t.escort ? `pendamping ${t.escort.fullName}` : "tanpa pendamping"}</span>
          </span>
          <TripStatusPill t={t} />
        </span>
        <span className="text-sm">{c.total} siswa · naik {c.boarded} · turun {c.alighted} · tidak naik {c.notBoarded} · tidak ikut {c.skipped} · belum dicatat {c.scheduled}</span>
        {t.cancelReason && <span className="text-sm text-muted-foreground">Dibatalkan: {t.cancelReason}</span>}
      </Link>
    </li>
  );
}

/** Portal antar-jemput siswa dan wali: status hari ini, pendaftaran, tidak ikut. */
export async function MyTransportPage({ studentId, guardian }: { studentId?: string; guardian: boolean }) {
  const [res, options] = await Promise.all([
    apiGet<MyTransport>(`/transport/mine${studentId ? `?studentId=${studentId}` : ""}`),
    guardian ? apiGet<TransportOptions>("/transport/options") : Promise.resolve(null),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const m = res.data;
  const today = todayJakarta();
  const opts = options?.ok ? options.data : null;
  const e = m.enrollment;
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2" aria-labelledby="hari-ini">
        <h2 id="hari-ini" className="font-semibold">Hari ini ({m.today.date})</h2>
        {m.today.trips.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {m.today.trips.map((t) => (
              <li key={t.direction} className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{TRIP_DIRECTION_LABELS[t.direction]}{t.time ? ` · ±${t.time}` : ""}</span>
                  {t.status === "CANCELLED" ? <StatusPill tone="muted">Perjalanan dibatalkan</StatusPill> : t.riderStatus && <StatusPill tone={t.riderStatus === "ALIGHTED" ? "ok" : t.riderStatus === "BOARDED" ? "warn" : t.riderStatus === "NOT_BOARDED" ? "bad" : "module"}>{RIDER_STATUS_LABELS[t.riderStatus]}</StatusPill>}
                </span>
                <span className="text-sm text-muted-foreground">{t.stopName ?? "Halte —"}{t.boardedAt ? ` · naik ${t.boardedAt}` : ""}{t.alightedAt ? ` · turun ${t.alightedAt}` : ""}{t.delayMinutes ? ` · terlambat ±${t.delayMinutes} menit` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Tidak ada perjalanan antar-jemput hari ini.</p>}
      </section>
      <Section title="Pendaftaran" description="Status naik/turun berasal dari catatan pendamping, bukan GPS.">
        {e ? (
          <div className="flex flex-col gap-2">
            <p className="flex flex-wrap items-center gap-2"><EnrollmentStatusPill status={e.status} /><span className="text-sm">{enrollmentLine(e)}</span></p>
            {e.handover && <p className="text-sm">Wajib diserahkan ke penjemput berhak saat pulang.</p>}
            {e.decisionNote && <p className="text-sm text-muted-foreground">Catatan koordinator: {e.decisionNote}</p>}
            {m.pendingChange && <p className="flex flex-wrap items-center gap-2 text-sm">Pengajuan pindah: <EnrollmentStatusPill status={m.pendingChange.status} /> {enrollmentLine(m.pendingChange)}</p>}
            {guardian && (
              <div className="flex flex-wrap gap-2">
                {(e.status === "ACCEPTED" || e.status === "APPLIED" || e.status === "WAITLISTED") && <EndEnrollment e={e} today={today} />}
                {m.pendingChange && <EndEnrollment e={m.pendingChange} today={today} />}
                {e.status === "ACCEPTED" && !m.pendingChange && opts && <ChangeRequest studentId={m.student.id} options={opts} today={today} current={e} />}
              </div>
            )}
          </div>
        ) : guardian && opts ? <ApplyForm studentId={m.student.id} options={opts} today={today} /> : <p className="text-sm text-muted-foreground">Belum terdaftar antar-jemput. Orang tua/wali mendaftarkan dari portal wali.</p>}
      </Section>
      {e?.status === "ACCEPTED" && (
        <Section title="Tidak ikut" description="Batas memberi tahu: 06:00 untuk perjalanan pagi, 12:00 untuk pulang. Setelah itu hubungi pendamping.">
          {guardian && <SkipForm studentId={m.student.id} today={today} />}
          {m.skips.length ? (
            <ul className="flex flex-col divide-y rounded-lg border">
              {m.skips.map((s) => <li key={s.id} className="flex items-center justify-between gap-2 p-2 text-sm"><span>{s.date} · {TRIP_DIRECTION_LABELS[s.direction]}</span>{s.canUndo && <UndoSkip id={s.id} />}</li>)}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Tidak ada tanda tidak ikut.</p>}
        </Section>
      )}
      {guardian && m.routineMuted !== null && (
        <Section title="Notifikasi naik/turun" description="Berlaku untuk akun Anda dan anak ini saja.">
          <MuteToggle studentId={m.student.id} muted={m.routineMuted} />
        </Section>
      )}
      {guardian && m.stopProposals && (
        <Section title="Usulkan halte baru" description="Halte dekat rumah belum ada di daftar? Usulkan; koordinator membuat halte atau menjelaskan alasannya.">
          <StopProposalForm studentId={m.student.id} pendingCount={m.stopProposals.filter((p) => p.status === "PENDING").length} />
          {m.stopProposals.length > 0 && (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {m.stopProposals.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                  <span>{p.name}{p.landmark ? <span className="text-muted-foreground"> · {p.landmark}</span> : null}{p.decisionNote ? <span className="block text-xs text-muted-foreground">Alasan: {p.decisionNote}</span> : null}</span>
                  <StatusPill tone={p.status === "APPROVED" ? "ok" : p.status === "REJECTED" ? "bad" : "warn"}>{STOP_PROPOSAL_STATUS_LABELS[p.status]}</StatusPill>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
      {m.history.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="riwayat">
          <h2 id="riwayat" className="font-semibold">Riwayat pendaftaran</h2>
          <ul className="flex flex-col gap-1 text-sm">{m.history.map((h) => <li key={h.id} className="flex flex-wrap items-center gap-2"><EnrollmentStatusPill status={h.status} />{enrollmentLine(h)}</li>)}</ul>
        </section>
      )}
      {!e && !guardian && <EmptyState title="Belum terdaftar" />}
    </div>
  );
}
