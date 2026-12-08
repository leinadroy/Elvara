import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { STAFF_ATTENDANCE_STATUS_LABELS, STAFF_ATTENDANCE_STATUSES, type MyStaffAttendance, type StaffAttendanceCorrectionView } from "@smart-school/contracts";
import { Picker } from "@/components/academics/picker";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AttendanceDays, monthOptions } from "@/components/staff/r3a-bits";
import { CheckInCard, CorrectionForm } from "@/components/staff/r3a-forms";
import { apiGet, flatParams } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Kehadiran saya" };

async function Content({ searchParams }: PageProps<"/staff/attendance">) {
  await connection();
  const sp = flatParams(await searchParams);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const month = sp.month ?? today.slice(0, 7);
  const [res, corrections] = await Promise.all([
    apiGet<MyStaffAttendance>(`/me/staff-attendance?month=${month}`),
    apiGet<StaffAttendanceCorrectionView[]>("/me/staff-attendance/corrections"),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const a = res.data;
  if (!a.employee) return <EmptyState title="Akun ini tidak terhubung ke data pegawai" description="Kehadiran pegawai hanya untuk akun guru dan staf." />;
  return (
    <div className="flex flex-col gap-4">
      <CheckInCard today={a.today} shifts={a.shiftsToday} nightShift={a.nightShift} />
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-semibold">Rekap bulan</h2>
          <Picker action="/staff/attendance" fields={[{ name: "month", label: "Bulan", value: month, options: monthOptions(today) }]} />
        </div>
        <dl className="flex flex-wrap gap-2 text-xs">
          {STAFF_ATTENDANCE_STATUSES.filter((s) => s !== "PENDING").map((s) => (
            <div key={s} className="rounded-md bg-muted px-2 py-1"><dt className="inline">{STAFF_ATTENDANCE_STATUS_LABELS[s]}</dt> <dd className="inline font-semibold tabular-nums">{a.counts[s]}</dd></div>
          ))}
        </dl>
        <AttendanceDays days={a.days} />
      </section>
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="font-semibold">Ajukan koreksi</h2>
        <p className="text-sm text-muted-foreground">Bila jam masuk/pulang tidak tercatat atau salah. Catatan asli tetap tersimpan; koreksi diputuskan admin kepegawaian.</p>
        <CorrectionForm today={today} />
        {corrections.ok && corrections.data.length > 0 && (
          <ul className="flex flex-col divide-y text-sm">
            {corrections.data.slice(0, 10).map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{formatDate(c.date)} · usulan {c.proposed.checkIn ?? "—"}–{c.proposed.checkOut ?? "—"}</span>
                <span className="text-muted-foreground">{c.decision === "PENDING" ? "Menunggu" : c.decision === "APPROVED" ? "Disetujui" : "Ditolak"}{c.decisionNote ? ` · ${c.decisionNote}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function MyStaffAttendancePage(props: PageProps<"/staff/attendance">) {
  return (
    <>
      <PageHeader title="Kehadiran saya" description="Catat masuk dan pulang, lihat rekap, dan ajukan koreksi." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
