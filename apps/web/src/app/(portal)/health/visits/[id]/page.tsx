import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HEALTH_COMPLAINT_LABELS, HEALTH_OUTCOME_LABELS, type HealthComplaint, type HealthOutcome, type HealthVisitView } from "@smart-school/contracts";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { ConfidentialNote, Section } from "@/components/safety/safety-bits";
import { CloseVisitForm, VisitNotesForm } from "@/components/safety/care-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Rincian kunjungan ruang kesehatan" };

type Detail = HealthVisitView & { history: { id: string; arrivedAt: string; complaint: HealthComplaint; outcome: HealthOutcome | null }[] };

async function Content({ params }: PageProps<"/health/visits/[id]">) {
  const { id } = await params;
  const res = await apiGet<Detail>(`/health/visits/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const v = res.data;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <ConfidentialNote>Data kesehatan siswa. Pembukaan halaman ini tercatat di log audit.</ConfidentialNote>
      <Section title={`${v.student.name}${v.student.classCode ? ` (${v.student.classCode})` : ""}`}>
        <DefinitionList items={[
          { label: "Datang", value: formatDateTime(v.arrivedAt) },
          { label: "Keluhan", value: HEALTH_COMPLAINT_LABELS[v.complaint] },
          { label: "Hasil", value: v.outcome ? `${HEALTH_OUTCOME_LABELS[v.outcome]}${v.referralTarget ? ` ke ${v.referralTarget}` : ""}` : "Masih di ruang kesehatan" },
          { label: "Keluar", value: formatDateTime(v.leftAt) },
          { label: "Wali", value: v.guardianNotifiedAt ? `Diberi tahu ${formatDateTime(v.guardianNotifiedAt)}` : `Belum diberi tahu (${v.guardianAccounts} akun wali)` },
          { label: "Dicatat oleh", value: v.recordedBy },
        ]} />
      </Section>
      <Section title="Catatan"><VisitNotesForm v={v} /></Section>
      {!v.leftAt && <Section title="Selesaikan kunjungan"><CloseVisitForm v={v} /></Section>}
      <Section title="Riwayat kunjungan siswa ini">
        {!v.history.length ? <p className="text-sm text-muted-foreground">Tidak ada kunjungan lain.</p> : (
          <ul className="flex flex-col gap-1 text-sm">{v.history.map((h) => <li key={h.id}><Link href={`/health/visits/${h.id}`} className="text-primary underline">{formatDateTime(h.arrivedAt)}</Link> · {HEALTH_COMPLAINT_LABELS[h.complaint]}{h.outcome ? ` · ${HEALTH_OUTCOME_LABELS[h.outcome]}` : ""}</li>)}</ul>
        )}
      </Section>
    </div>
  );
}

export default function HealthVisitPage(props: PageProps<"/health/visits/[id]">) {
  return (
    <>
      <PageHeader title="Rincian kunjungan ruang kesehatan" back={{ href: "/health/visits", label: "Kunjungan ruang kesehatan" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
