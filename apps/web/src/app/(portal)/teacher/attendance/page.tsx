import type { Metadata } from "next";
import { Suspense } from "react";
import { WEEKDAY_LABELS, type TeacherToday } from "@smart-school/contracts";
import { OpenSessionButton } from "@/components/attendance/open-session-button";
import { SessionBadge } from "@/components/attendance/status";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { AdHocSessionForm } from "./ad-hoc";
import { apiGet } from "@/lib/api-server";
import { formatDate } from "@/lib/format";
import { weekdayOf } from "@/components/staff/r3a-bits";

export const metadata: Metadata = { title: "Absensi hari ini" };

async function Content() {
  const res = await apiGet<TeacherToday>("/teacher/today");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const t = res.data;
  return (
    <>
      <PageHeader
        title="Absensi hari ini"
        description={`${WEEKDAY_LABELS[t.weekday]}, ${formatDate(t.date)}${t.term ? ` · ${t.term.name}` : ""}. Catatan bisa diubah sampai pukul 23.59; sesudahnya lewat koreksi.`}
      />
      {t.lessons.length === 0 ? (
        <EmptyState title="Tidak ada jadwal mengajar hari ini" description={t.term ? "Jadwal mengikuti versi jadwal yang sudah diterbitkan bagian kurikulum." : "Hari ini di luar masa semester."} />
      ) : (
        <ul className="flex flex-col gap-2">
          {t.lessons.map((l) => (
            <li key={l.timetableSlotId} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
              <div className="flex w-28 flex-col">
                <span className="font-mono text-sm font-semibold tabular-nums">{l.startTime}</span>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">s.d. {l.endTime}</span>
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-lg font-semibold">{l.classGroup.code}</span>
                <span className="text-sm text-muted-foreground">
                  {l.subject.name}
                  {l.room && ` · Ruang ${l.room.code}`}
                  {l.substituteFor && ` · menggantikan ${l.substituteFor.fullName}`}
                </span>
              </div>
              {l.session && (
                <span className="flex items-center gap-2 text-sm">
                  <SessionBadge status={l.session.status} />
                  <span className="tabular-nums">
                    {l.session.filled}/{l.session.total} terisi
                  </span>
                </span>
              )}
              {l.unavailable ? (
                <span className="rounded-md bg-muted px-2 py-1 text-sm text-muted-foreground">
                  {l.unavailable.kind === "CANCELLED" ? "Dibatalkan" : `Digantikan ${l.unavailable.substitute}`}: {l.unavailable.reason}
                </span>
              ) : (
                <OpenSessionButton timetableSlotId={l.timetableSlotId} date={l.date} sessionId={l.session?.id ?? null} label={l.session ? "Lanjutkan" : "Isi absensi"} />
              )}
            </li>
          ))}
        </ul>
      )}
      {t.adHocSessions.length > 0 && (
        <section aria-label="Sesi tambahan hari ini" className="flex flex-col gap-2">
          <h2 className="font-semibold">Sesi tambahan hari ini</h2>
          <ul className="flex flex-col gap-2">
            {t.adHocSessions.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-lg font-semibold">{x.classGroup.code}</span>
                  <span className="text-sm text-muted-foreground">{x.reason}</span>
                </div>
                <span className="flex items-center gap-2 text-sm">
                  <SessionBadge status={x.status} />
                  <span className="tabular-nums">
                    {x.filled}/{x.total} terisi
                  </span>
                </span>
                <LinkButton href={`/teacher/attendance/sessions/${x.id}`} variant="outline">
                  Buka
                </LinkButton>
              </li>
            ))}
          </ul>
        </section>
      )}
      {t.homeroomClasses.length > 0 && (
        <section aria-label="Sesi tambahan" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <div>
            <h2 className="font-semibold">Sesi tambahan (wali kelas)</h2>
            <p className="text-sm text-muted-foreground">
              Untuk kegiatan di luar jadwal rombel binaan Anda ({t.homeroomClasses.map((c) => c.code).join(", ")}). Koreksi absensi rombel ini menunggu keputusan Anda di menu Koreksi absensi.
            </p>
          </div>
          <AdHocSessionForm classes={t.homeroomClasses} today={t.date} />
        </section>
      )}
      <section aria-labelledby="recent-title" className="flex flex-col gap-2">
        <div>
          <h2 id="recent-title" className="font-semibold">Sesi 7 hari terakhir</h2>
          <p className="text-sm text-muted-foreground">Buka sesi untuk melihat isinya atau mengajukan koreksi beralasan bila ada yang salah.</p>
        </div>
        {t.recentSessions.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Belum ada sesi dalam 7 hari terakhir.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {t.recentSessions.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
                <div className="flex w-48 flex-col">
                  <span className="text-sm font-semibold">{weekdayOf(x.date)}, {formatDate(x.date)}</span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">{x.startTime ? `${x.startTime}–${x.endTime}` : "Sesi tambahan"}</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{x.classGroup.code}</span>
                  <span className="text-sm text-muted-foreground">{x.subject?.name ?? "Sesi tambahan"}</span>
                </div>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <SessionBadge status={x.status} />
                  <span className="tabular-nums">{x.filled}/{x.total} terisi</span>
                  {x.pendingCorrections > 0 && <span className="rounded-md bg-accent px-2 py-0.5 text-xs text-accent-foreground">{x.pendingCorrections} koreksi menunggu</span>}
                </span>
                <LinkButton href={`/teacher/attendance/sessions/${x.id}`} variant="outline">
                  Buka
                </LinkButton>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function TeacherAttendancePage() {
  return (
    <Suspense fallback={<LoadingBlock rows={4} />}>
      <Content />
    </Suspense>
  );
}
