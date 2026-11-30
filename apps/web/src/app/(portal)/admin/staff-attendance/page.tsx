import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { STAFF_ATTENDANCE_STATUS_LABELS, STAFF_ATTENDANCE_STATUSES, type StaffAttendanceCorrectionView, type StaffDailyRecap } from "@smart-school/contracts";
import { Picker } from "@/components/academics/picker";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AttendanceBadge } from "@/components/staff/r3a-bits";
import { DecisionButtons } from "@/components/staff/r3a-forms";
import { apiGet, flatParams, getMe } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Kehadiran pegawai" };
const BASE = "/admin/staff-attendance";

async function Daily({ date }: { date?: string }) {
  const res = await apiGet<StaffDailyRecap>(`/staff-attendance/daily${date ? `?date=${date}` : ""}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  return (
    <div className="flex flex-col gap-3">
      <Picker action={BASE} fields={[{ name: "date", label: "Tanggal", value: r.date, options: [], type: "date" }]} />
      <dl className="flex flex-wrap gap-2 text-xs">
        {STAFF_ATTENDANCE_STATUSES.map((s) => <div key={s} className="rounded-md bg-muted px-2 py-1"><dt className="inline">{STAFF_ATTENDANCE_STATUS_LABELS[s]}</dt> <dd className="inline font-semibold tabular-nums">{r.counts[s]}</dd></div>)}
      </dl>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[620px] text-sm">
          <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-3 py-2 font-medium">Pegawai</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Masuk</th><th className="px-3 py-2 font-medium">Pulang</th><th className="px-3 py-2 font-medium">Jadwal mulai</th></tr></thead>
          <tbody className="divide-y">
            {r.rows.map((row) => (
              <tr key={row.employee.id}>
                <td className="px-3 py-2"><Link className="font-medium hover:underline" href={`${BASE}/${row.employee.id}?month=${r.date.slice(0, 7)}`}>{row.employee.fullName}</Link><span className="block text-xs text-muted-foreground">{row.employee.position}</span></td>
                <td className="px-3 py-2"><span className="flex flex-wrap items-center gap-1"><AttendanceBadge status={row.status} />{row.status === "LATE" && <span className="text-xs text-muted-foreground">{row.lateMinutes} mnt</span>}{row.leave && <span className="text-xs text-muted-foreground">{row.leave.type}</span>}{row.pendingCorrection && <span className="text-xs text-primary">koreksi menunggu</span>}</span></td>
                <td className="px-3 py-2 tabular-nums">{row.checkIn ?? "—"}</td>
                <td className="px-3 py-2 tabular-nums">{row.checkOut ?? "—"}</td>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">{row.expectedStart ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">&quot;Belum ada catatan&quot; untuk hari ini; hari yang sudah lewat dengan tugas tanpa catatan masuk menjadi alpa.</p>
    </div>
  );
}

async function Corrections() {
  const res = await apiGet<StaffAttendanceCorrectionView[]>("/staff-attendance/corrections?status=PENDING");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.length) return <EmptyState title="Tidak ada koreksi yang menunggu" />;
  return (
    <ul className="flex flex-col gap-3">
      {res.data.map((c) => (
        <li key={c.id} className="grid gap-3 rounded-2xl border bg-card p-4 text-sm md:grid-cols-[1fr_auto]">
          <div className="flex flex-col gap-1">
            <p className="font-medium">{c.employee.fullName} · {formatDate(c.date)}</p>
            <p>Tercatat: {c.current.status ? STAFF_ATTENDANCE_STATUS_LABELS[c.current.status] : "—"} · masuk {c.current.checkIn ?? "—"} · pulang {c.current.checkOut ?? "—"}</p>
            <p>Usulan: masuk {c.proposed.checkIn ?? "(tetap)"} · pulang {c.proposed.checkOut ?? "(tetap)"}</p>
            <p className="text-muted-foreground">Alasan: {c.reason} · diajukan {formatDateTime(c.createdAt)}</p>
          </div>
          <DecisionButtons path={`/staff-attendance/corrections/${c.id}/decision`} subject={`koreksi ${c.employee.fullName} tanggal ${formatDate(c.date)}`} />
        </li>
      ))}
    </ul>
  );
}

async function Content({ searchParams }: PageProps<"/admin/staff-attendance">) {
  await connection();
  const sp = flatParams(await searchParams);
  const me = await getMe();
  const canManage = me.permissions.includes("staff-attendance:manage");
  const tab = sp.tab === "koreksi" && canManage ? "koreksi" : "harian";
  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <nav aria-label="Bagian" className="flex gap-4 text-sm">
          <Link href={BASE} aria-current={tab === "harian" ? "page" : undefined} className={tab === "harian" ? "font-semibold underline" : "text-primary underline"}>Rekap harian</Link>
          <Link href={`${BASE}?tab=koreksi`} aria-current={tab === "koreksi" ? "page" : undefined} className={tab === "koreksi" ? "font-semibold underline" : "text-primary underline"}>Koreksi menunggu</Link>
        </nav>
      )}
      {tab === "koreksi" ? <Corrections /> : <Daily date={sp.date} />}
    </div>
  );
}

export default function StaffAttendanceAdminPage(props: PageProps<"/admin/staff-attendance">) {
  return (
    <>
      <PageHeader title="Kehadiran pegawai" description="Rekap harian dari catatan masuk/pulang, tugas terjadwal, dan cuti disetujui." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
