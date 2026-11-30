import { LEAVE_STATUS_LABELS, STAFF_ATTENDANCE_STATUS_LABELS, WEEKDAY_LABELS, type LeaveStatus, type StaffAttendanceDay, type StaffAttendanceStatus } from "@smart-school/contracts";
import { formatDate } from "@/lib/format";

/** Status kehadiran pegawai sebagai teks + warna (blueprint). */
export function AttendanceBadge({ status }: { status: StaffAttendanceStatus }) {
  const cls =
    status === "PRESENT" ? "bg-secondary text-secondary-foreground"
      : status === "LATE" ? "border border-primary text-foreground"
      : status === "ABSENT" ? "bg-primary text-primary-foreground"
      : status === "LEAVE" ? "bg-muted text-foreground"
      : "border border-dashed text-muted-foreground";
  return <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>{STAFF_ATTENDANCE_STATUS_LABELS[status]}</span>;
}

export function LeaveBadge({ status }: { status: LeaveStatus }) {
  const cls = status === "APPROVED" ? "bg-secondary text-secondary-foreground" : status === "PENDING" ? "border border-[var(--module)] text-foreground" : "bg-muted text-muted-foreground";
  return <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>{LEAVE_STATUS_LABELS[status]}</span>;
}

export const weekdayOf = (date: string) => WEEKDAY_LABELS[((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1];

/** Tabel hari kehadiran (pribadi atau satu pegawai). */
export function AttendanceDays({ days }: { days: StaffAttendanceDay[] }) {
  if (!days.length) return <p className="text-sm text-muted-foreground">Belum ada catatan pada bulan ini.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-3 py-2 font-medium">Tanggal</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Masuk</th>
            <th className="px-3 py-2 font-medium">Pulang</th>
            <th className="px-3 py-2 font-medium">Jadwal mulai</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {days.map((d) => (
            <tr key={d.date}>
              <td className="px-3 py-2">{weekdayOf(d.date)}, {formatDate(d.date)}</td>
              <td className="px-3 py-2">
                <span className="flex flex-wrap items-center gap-1">
                  <AttendanceBadge status={d.status} />
                  {d.status === "LATE" && <span className="text-xs text-muted-foreground">{d.lateMinutes} mnt</span>}
                  {d.leave && <span className="text-xs text-muted-foreground">{d.leave.type}</span>}
                  {d.corrected && <span className="text-xs text-muted-foreground">dikoreksi</span>}
                  {d.pendingCorrection && <span className="text-xs text-primary">koreksi menunggu</span>}
                </span>
              </td>
              <td className="px-3 py-2 tabular-nums">{d.checkIn ?? "—"}</td>
              <td className="px-3 py-2 tabular-nums">{d.checkOut ?? "—"}</td>
              <td className="px-3 py-2 tabular-nums text-muted-foreground">{d.expectedStart ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 12 bulan terakhir untuk pemilih bulan. */
export function monthOptions(today: string) {
  const out: { value: string; label: string }[] = [];
  const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  for (let i = 0; i < 12; i++) {
    const value = d.toISOString().slice(0, 7);
    out.push({ value, label: new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(d) });
    d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return out;
}
