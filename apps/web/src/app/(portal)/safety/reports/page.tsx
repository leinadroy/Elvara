import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SAFETY_CATEGORY_LABELS, type MySafetyReportItem } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { ReporterStatusPill } from "@/components/safety/safety-bits";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Laporan keselamatan saya" };

async function Content() {
  const res = await apiGet<MySafetyReportItem[]>("/safety/reports/mine");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.length) return <EmptyState title="Belum ada laporan" description="Laporan yang Anda kirim muncul di sini beserta statusnya." action={<LinkButton href="/safety/reports/new">Laporkan sesuatu</LinkButton>} />;
  return (
    <ul className="mx-auto flex w-full max-w-2xl flex-col gap-2">
      {res.data.map((r) => (
        <li key={r.id}>
          <Link href={`/safety/reports/${r.id}`} className="flex flex-wrap items-center gap-2 rounded-xl border p-3 hover:bg-muted">
            <strong>{r.reportNo}</strong>
            <ReporterStatusPill s={r.status} />
            <span className="text-sm">{SAFETY_CATEGORY_LABELS[r.category]}</span>
            <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(r.createdAt)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function MyReportsPage() {
  return (
    <>
      <PageHeader title="Laporan keselamatan saya" description="Status aman: Diterima, Ditangani, Perlu informasi, Selesai." actions={<LinkButton href="/safety/reports/new">Laporkan sesuatu</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
