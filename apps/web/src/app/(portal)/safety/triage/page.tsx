import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROLE_LABELS, SAFETY_CATEGORY_LABELS, type SafetyTriageItem } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Pill } from "@/components/safety/safety-bits";
import { AutoRefresh } from "@/components/safety/safety-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Antrean laporan" };

function age(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} menit` : m < 1440 ? `${Math.floor(m / 60)} jam` : `${Math.floor(m / 1440)} hari`;
}

async function Content() {
  const res = await apiGet<SafetyTriageItem[]>("/safety/triage");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.length) return <EmptyState title="Antrean kosong" description="Laporan baru muncul di sini. Laporan yang menyebut Anda tidak ditampilkan kepada Anda." />;
  return (
    <ul className="mx-auto flex w-full max-w-3xl flex-col gap-2">
      <AutoRefresh seconds={30} />
      {res.data.map((r) => (
        <li key={r.id}>
          <Link href={`/safety/triage/${r.id}`} className={`flex flex-col gap-1 rounded-xl border p-3 hover:bg-muted ${r.dangerNow ? "border-destructive/50 bg-destructive/5" : ""}`}>
            <span className="flex flex-wrap items-center gap-2">
              <strong>{r.reportNo}</strong>
              {r.dangerNow && <Pill tone="danger">Bahaya sekarang</Pill>}
              {r.overdue && <Pill tone="warn">Lewat target</Pill>}
              {r.escalatedToManagement && <Pill tone="info">Diteruskan ke kepala sekolah</Pill>}
              <span className="text-sm">{SAFETY_CATEGORY_LABELS[r.category]}</span>
            </span>
            <span className="text-xs text-muted-foreground">
              Dari {ROLE_LABELS[r.reporterRole].toLowerCase()}{r.student ? ` · siswa ${r.student.name}${r.student.classCode ? ` (${r.student.classCode})` : ""}` : ""} · menunggu {age(r.createdAt)} · target {formatDateTime(r.triageDueAt)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function TriagePage() {
  return (
    <>
      <PageHeader title="Antrean laporan" description="Laporan keselamatan yang belum dipilah. Target: 15 menit bila ada bahaya sekarang, selain itu 1 hari sekolah." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
