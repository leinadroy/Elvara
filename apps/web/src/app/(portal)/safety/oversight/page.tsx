import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { SafetyCaseStatus, SafetyUrgency } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { CaseStatusPill, ConfidentialNote, UrgencyPill } from "@/components/safety/safety-bits";
import { GrantForm } from "@/components/safety/case-forms";
import { apiGet } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Pengawasan keselamatan" };

type Row = { id: string; reportNo: string; status: SafetyCaseStatus; urgency: SafetyUrgency; ownerName: string; openedAt: string; closedAt: string | null; grantExpiresAt: string | null };

async function Content() {
  const res = await apiGet<Row[]>("/safety/oversight");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <ConfidentialNote>Daftar ini tanpa isi laporan. Membuka kasus memakai akses darurat: alasan wajib, berlaku 60 menit, tercatat di riwayat kasus dan log audit, dan penanggung jawab diberi tahu. Kasus yang menyebut Anda tidak ditampilkan.</ConfidentialNote>
      {!res.data.length ? <EmptyState title="Belum ada kasus" /> : (
        <ul className="flex flex-col gap-2">
          {res.data.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 rounded-xl border p-3">
              <span className="flex flex-wrap items-center gap-2"><strong>{c.reportNo}</strong><CaseStatusPill s={c.status} /><UrgencyPill u={c.urgency} /></span>
              <span className="text-xs text-muted-foreground">Penanggung jawab {c.ownerName} · dibuka {formatDate(c.openedAt)}{c.closedAt ? ` · selesai ${formatDate(c.closedAt)}` : ""}</span>
              {c.grantExpiresAt ? <span className="text-sm">Akses darurat aktif sampai {formatDateTime(c.grantExpiresAt)}. <Link href={`/safety/cases/${c.id}`} className="text-primary underline">Buka kasus</Link></span> : <GrantForm caseId={c.id} reportNo={c.reportNo} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function OversightPage() {
  return (
    <>
      <PageHeader title="Pengawasan keselamatan" description="Status kasus untuk kepala sekolah tanpa isi." actions={<LinkButton href="/safety/analytics" variant="outline">Ringkasan agregat</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
