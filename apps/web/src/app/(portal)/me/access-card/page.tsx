import type { Metadata } from "next";
import { Suspense } from "react";
import { CREDENTIAL_STATUS_LABELS, type MyAccessCard } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AccessCardFace } from "@/components/security/access-bits";
import { ReportLostButton } from "@/components/security/access-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Kartu akses saya" };

async function Content() {
  const res = await apiGet<MyAccessCard>("/me/access-card");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { card, previous, eligible } = res.data;
  if (!card) {
    return (
      <EmptyState
        title={eligible ? "Anda belum punya kartu akses aktif" : "Kartu akses hanya untuk siswa dan pegawai aktif"}
        description={
          previous
            ? `Kartu terakhir: ${CREDENTIAL_STATUS_LABELS[previous.status].toLowerCase()} ${formatDateTime(previous.revokedAt)}${previous.revokeReason ? ` (${previous.revokeReason})` : ""}. Hubungi admin sekolah untuk kartu pengganti.`
            : eligible ? "Hubungi admin sekolah untuk penerbitan kartu." : undefined
        }
      />
    );
  }
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <AccessCardFace c={card} />
      <p className="text-sm text-muted-foreground">Tunjukkan kode QR ini di gerbang bila kartu fisik tertinggal. Jangan bagikan foto kartu: siapa pun yang memegang kode ini bisa memakainya.</p>
      <div className="rounded-2xl border bg-card p-4">
        <p className="mb-2 text-sm">Kartu hilang atau kodenya tersebar? Laporkan agar kartu langsung dicabut.</p>
        <ReportLostButton />
      </div>
    </div>
  );
}

export default function MyAccessCardPage() {
  return (
    <>
      <PageHeader title="Kartu akses saya" description="Kartu QR untuk lewat gerbang sekolah." />
      <Suspense fallback={<LoadingBlock rows={3} />}><Content /></Suspense>
    </>
  );
}
