import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROLE_LABELS, SAFETY_CATEGORY_LABELS, SAFETY_CONTACT_LABELS, type SafetyReportForTriage } from "@smart-school/contracts";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Attachments, ConfidentialNote, Pill, Section } from "@/components/safety/safety-bits";
import { TriageForm } from "@/components/safety/safety-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Pilah laporan" };

async function Content({ params }: PageProps<"/safety/triage/[id]">) {
  const { id } = await params;
  const res = await apiGet<SafetyReportForTriage>(`/safety/triage/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-lg">{r.reportNo}</strong>
        {r.dangerNow && <Pill tone="danger">Bahaya sekarang</Pill>}
        {r.overdue && <Pill tone="warn">Lewat target</Pill>}
        {r.escalatedToManagement && <Pill tone="info">Diteruskan ke kepala sekolah</Pill>}
      </div>
      <ConfidentialNote>
        {r.identityMode === "HIDDEN" ? "Pelapor merahasiakan namanya: nama hanya terlihat oleh Anda (penerima) dan penanggung jawab kasus, tidak oleh anggota tim." : "Pelapor mengizinkan namanya terlihat oleh tim yang menangani."} Pembukaan halaman ini tercatat di log audit.
      </ConfidentialNote>
      <Section title="Laporan">
        <DefinitionList items={[
          { label: "Jenis", value: SAFETY_CATEGORY_LABELS[r.category] },
          { label: "Cerita", value: <span className="whitespace-pre-line">{r.narrative}</span> },
          { label: "Kapan", value: r.whenText ?? "—" },
          { label: "Di mana", value: r.placeText ?? "—" },
          { label: "Pelapor", value: `${r.reporter.name} (${ROLE_LABELS[r.reporter.role].toLowerCase()})` },
          { label: "Dihubungi", value: SAFETY_CONTACT_LABELS[r.contactMode] },
          { label: "Siswa", value: r.student ? `${r.student.name}${r.student.classCode ? ` (${r.student.classCode})` : ""}` : "—" },
          { label: "Pegawai disebut", value: r.mentions.length ? r.mentions.join(", ") : "—" },
          ...(r.incidentNo ? [{ label: "Dari insiden", value: r.incidentNo }] : []),
          { label: "Diterima", value: `${formatDateTime(r.createdAt)} · target ${formatDateTime(r.triageDueAt)}` },
        ]} />
      </Section>
      <Section title="Lampiran"><Attachments items={r.attachments} /></Section>
      {r.status === "RECEIVED" ? (
        <Section title="Pemilahan"><TriageForm r={r} /></Section>
      ) : r.caseId ? (
        <p className="text-sm">Laporan ini sudah dibuka sebagai kasus. <Link href={`/safety/cases/${r.caseId}`} className="text-primary underline">Buka kasus</Link></p>
      ) : (
        <p className="text-sm text-muted-foreground">Laporan ini sudah dinyatakan di luar lingkup.</p>
      )}
    </div>
  );
}

export default function TriageDetailPage(props: PageProps<"/safety/triage/[id]">) {
  return (
    <>
      <PageHeader title="Pilah laporan" back={{ href: "/safety/triage", label: "Antrean laporan" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
