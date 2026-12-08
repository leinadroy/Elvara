import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { WEEKDAY_SHORT_LABELS, type WorkScheduleView, type WorkShiftOptions } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { EndSchedule, GenerateShiftsForm, WorkScheduleForm } from "@/components/staff/r3a-forms";
import { apiGet } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Pola kerja pegawai" };

const plus = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function Content() {
  await connection();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [res, options] = await Promise.all([apiGet<WorkScheduleView[]>("/work-schedules"), apiGet<WorkShiftOptions>("/work-shifts/options")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="flex flex-col gap-4">
      {res.data.length ? (
        <ul className="flex flex-col divide-y rounded-2xl border bg-card">
          {res.data.map((s) => (
            <li key={s.id} className={`flex flex-wrap items-start gap-3 p-4 text-sm ${s.active ? "" : "text-muted-foreground"}`}>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{s.employee.fullName}</span> · {s.title}
                <span className="block text-xs text-muted-foreground">
                  {s.weekdays.map((d) => WEEKDAY_SHORT_LABELS[d]).join(", ")} · {s.startTime}–{s.endTime}{s.endTime <= s.startTime ? " (+1 hari)" : ""}{s.room ? ` · ${s.room.code}` : ""} · berlaku {formatDate(s.validFrom)}{s.validTo ? ` s.d. ${formatDate(s.validTo)}` : ""}
                </span>
              </span>
              {s.active ? <EndSchedule id={s.id} today={today} /> : <span className="text-xs">Berakhir</span>}
            </li>
          ))}
        </ul>
      ) : <EmptyState title="Belum ada pola kerja" description="Tambahkan pola di bawah, lalu buat tugas dari pola." />}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="font-semibold">Buat tugas dari pola</h2>
        <p className="text-sm text-muted-foreground">Membuat tugas harian untuk semua pola yang berlaku. Hari libur sekolah, cuti disetujui, tugas yang sudah ada, dan bentrok dilewati. Aman dijalankan berulang.</p>
        <GenerateShiftsForm from={today} to={plus(today, 13)} />
      </section>
      {options.ok && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">Pola baru</h2>
          <p className="text-sm text-muted-foreground">Mengganti pola: akhiri pola lama, lalu buat pola baru. Riwayat tidak ditimpa.</p>
          <WorkScheduleForm employees={options.data.employees.map((e) => ({ value: e.id, label: `${e.fullName} · ${e.position}` }))} rooms={options.data.rooms.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))} today={today} />
        </section>
      )}
    </div>
  );
}

export default function WorkSchedulesPage() {
  return (
    <>
      <PageHeader title="Pola kerja pegawai" description="Pola mingguan menentukan hari dan jam kerja; tugas harian dibuat dari pola dan menjadi acuan terlambat." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
