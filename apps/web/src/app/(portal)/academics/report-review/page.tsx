import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, flatParams } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";
import { ReopenReport } from "./[reportId]/review-actions";
import { BulkApproveReports } from "@/components/grading/report-bulk";

export const metadata: Metadata = { title: "Peninjauan rapor" };

type QueueItem = {
  id: string;
  submittedAt: string | null;
  decidedAt: string | null;
  currentVersionNo: number;
  student: { nis: string; person: { fullName: string } };
  term: { name: string };
  classGroup: { code: string };
};

const base = "/academics/report-review";

async function Queue({ searchParams }: PageProps<"/academics/report-review">) {
  const published = flatParams(await searchParams).status === "published";
  const result = await apiGet<QueueItem[]>(`/report-cards/review-queue?status=${published ? "PUBLISHED" : "SUBMITTED"}`);
  return <div className="grid gap-3">
    <nav aria-label="Status rapor" className="flex flex-wrap gap-4 text-sm">
      <Link className="text-primary underline" href={base} aria-current={!published ? "page" : undefined}>Menunggu persetujuan</Link>
      <Link className="text-primary underline" href={`${base}?status=published`} aria-current={published ? "page" : undefined}>Sudah terbit</Link>
    </nav>
    {!result.ok ? <ApiErrorState status={result.status} error={result.error} />
      : !result.data.length ? <EmptyState title={published ? "Belum ada rapor terbit" : "Tidak ada rapor menunggu persetujuan"} />
      : <>
    {!published && (() => {
      const groups = new Map<string, QueueItem[]>();
      for (const report of result.data) groups.set(report.classGroup.code, [...(groups.get(report.classGroup.code) ?? []), report]);
      return <section aria-label="Setujui per rombel" className="grid gap-3 rounded-lg border bg-card p-4 text-sm">
        <p className="text-muted-foreground">Periksa contoh rapor lewat nama siswa bila perlu, lalu setujui per rombel. Rapor revisi tetap disetujui satu per satu dengan alasan.</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {[...groups].sort(([a], [b]) => a.localeCompare(b, "id")).map(([code, reports]) => {
            const firstTime = reports.filter((report) => report.currentVersionNo === 0);
            return <li key={code} className="grid gap-2 rounded-md border p-3">
              <p className="font-medium">{code} · {reports.length} menunggu{reports.length > firstTime.length ? ` (${reports.length - firstTime.length} revisi)` : ""}</p>
              <BulkApproveReports ids={firstTime.map((report) => report.id)} classCode={code} />
            </li>;
          })}
        </ul>
      </section>;
    })()}
    <ul className="divide-y rounded-lg border bg-card">
    {result.data.map((report) => (
      <li key={report.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
        <div>
          {published ? <p className="font-medium">{report.student.person.fullName}</p>
            : <Link className="font-medium text-primary hover:underline" href={`${base}/${report.id}`}>{report.student.person.fullName}</Link>}
          <p className="text-muted-foreground">NIS {report.student.nis} · {report.classGroup.code} · {report.term.name}</p>
        </div>
        <span className="text-muted-foreground">{published ? `Versi ${report.currentVersionNo} · ${formatDateTime(report.decidedAt)}` : formatDateTime(report.submittedAt)}</span>
        {published && <details className="w-full">
          <summary className="cursor-pointer text-primary">Mulai revisi</summary>
          <div className="mt-2"><ReopenReport id={report.id} /></div>
        </details>}
      </li>
    ))}
  </ul>
  </>}
  </div>;
}

export default function ReportReviewQueuePage(props: PageProps<"/academics/report-review">) {
  return <><PageHeader title="Peninjauan rapor" /><Suspense fallback={<LoadingBlock rows={4} />}><Queue {...props} /></Suspense></>;
}
