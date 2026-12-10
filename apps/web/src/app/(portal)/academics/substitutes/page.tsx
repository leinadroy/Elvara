import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import type { LeaveCoverage } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { LeaveBadge, weekdayOf } from "@/components/staff/r3a-bits";
import { CoverLesson } from "@/components/staff/r3a-forms";
import { getAcademicOptions } from "@/lib/academics";
import { apiGet } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Guru pengganti" };

async function Content() {
  await connection();
  const [res, options] = await Promise.all([apiGet<LeaveCoverage[]>("/leave-requests/coverage"), getAcademicOptions()]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const withLessons = res.data.filter((c) => c.lessons.length);
  if (!withLessons.length) return <EmptyState title="Tidak ada pertemuan yang perlu pengganti" description="Cuti guru yang menunggu atau disetujui dan jatuh pada jam mengajar akan muncul di sini." />;
  return (
    <ul className="flex flex-col gap-4">
      {withLessons.map(({ leave, lessons, open }) => {
        const teachers = (options?.teachers ?? []).filter((t) => t.id !== leave.employee.id).map((t) => ({ value: t.id, label: t.fullName }));
        return (
          <li key={leave.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 text-sm">
            <div className="flex flex-col gap-1">
              <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{leave.employee.fullName}</span><LeaveBadge status={leave.status} /></p>
              <p>{leave.type.name} · {formatDate(leave.startDate)}{leave.endDate !== leave.startDate ? ` – ${formatDate(leave.endDate)}` : ""}</p>
              <p className={open ? "text-primary" : "text-muted-foreground"}>{open ? `${open} dari ${lessons.length} pertemuan belum diatur.` : `Semua ${lessons.length} pertemuan sudah diatur.`}</p>
              {leave.status === "PENDING" && <p className="text-xs text-muted-foreground">Cuti belum disetujui. Pengganti boleh disiapkan lebih dulu; hapus bila cuti ditolak.</p>}
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Tanggal</th>
                    <th className="px-3 py-2 font-medium">Jam</th>
                    <th className="px-3 py-2 font-medium">Kelas · mata pelajaran</th>
                    <th className="px-3 py-2 font-medium">Pengganti</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {lessons.map((l) => {
                    const label = `${l.classGroup.code} ${l.subject.name} ${formatDate(l.date)} ${l.startTime}`;
                    return (
                      <tr key={`${l.slotId}-${l.date}`}>
                        <td className="px-3 py-2 whitespace-nowrap">{weekdayOf(l.date)}, {formatDate(l.date)}</td>
                        <td className="px-3 py-2 tabular-nums whitespace-nowrap">{l.startTime}–{l.endTime}</td>
                        <td className="px-3 py-2"><Link href={`/academics/timetable?classGroupId=${l.classGroup.id}`} className="text-primary underline">{l.classGroup.code}</Link> · {l.subject.name}</td>
                        <td className="px-3 py-2">
                          {l.change ? (
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground">{l.change.kind === "CANCELLED" ? "Ditiadakan" : l.change.substitute ? `Diganti ${l.change.substitute.fullName}` : "Diganti (ruang)"}</span>
                              <ActionButton method="DELETE" path={`/timetable/exceptions/${l.change.id}`} label="Hapus" variant="ghost" size="xs" confirm={`Hapus pengaturan pertemuan ${label}?`} />
                            </span>
                          ) : (
                            <CoverLesson slotId={l.slotId} date={l.date} teachers={teachers} reason={`Guru cuti (${leave.type.name}).`} label={label} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function SubstitutesPage() {
  return (
    <>
      <PageHeader title="Guru pengganti" description="Pertemuan mengajar yang jatuh pada hari cuti guru, mulai hari ini. Pengganti dicatat sebagai perubahan jadwal per tanggal." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
