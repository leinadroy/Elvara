import type { Metadata } from "next";
import { Suspense } from "react";
import { SAFETY_CATEGORY_LABELS, SAFETY_CONTACT_LABELS, SAFETY_IDENTITY_LABELS, SAFETY_ATTACHMENT_MAX_FILES, type MySafetyReportDetail } from "@smart-school/contracts";
import { FileUploadButton } from "@/components/file-upload-button";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Attachments, HelpContacts, Messages, ReporterStatusPill, Section } from "@/components/safety/safety-bits";
import { ReplyForm } from "@/components/safety/safety-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Laporan saya" };

const NEXT: Record<MySafetyReportDetail["status"], string> = {
  RECEIVED: "Konselor akan membaca laporan Anda dan membalas lewat halaman ini.",
  HANDLING: "Laporan Anda sedang ditangani. Konselor dapat mengirim pesan di sini.",
  NEED_INFO: "Konselor meminta informasi tambahan. Balas di bawah.",
  DONE: "Penanganan laporan ini sudah selesai. Buat laporan baru bila ada kejadian lain.",
};

async function Content({ params, searchParams }: PageProps<"/safety/reports/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const res = await apiGet<MySafetyReportDetail>(`/safety/reports/mine/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {sp.baru === "1" && (
        <div role="status" className="rounded-xl border-2 border-primary/40 bg-primary/5 p-4">
          <p className="text-lg font-semibold">Laporan {r.reportNo} sudah diterima</p>
          <p className="text-sm">Diterima {formatDateTime(r.createdAt)}. {NEXT.RECEIVED}</p>
        </div>
      )}
      {r.dangerNow && r.status !== "DONE" && <HelpContacts contacts={r.helpContacts} title="Bila masih dalam bahaya, hubungi" />}
      <div className="flex flex-wrap items-center gap-2"><ReporterStatusPill s={r.status} /><span className="text-sm text-muted-foreground">{NEXT[r.status]}</span></div>
      {r.outOfScopeReason && <Section title="Tanggapan konselor"><p className="whitespace-pre-line text-sm">{r.outOfScopeReason}</p></Section>}
      <Section title="Pesan">
        <Messages messages={r.messages} empty="Belum ada pesan dari konselor." />
        {r.canReply && <ReplyForm reportId={r.id} needInfo={r.status === "NEED_INFO"} />}
      </Section>
      <Section title="Laporan Anda">
        <DefinitionList items={[
          { label: "Jenis", value: SAFETY_CATEGORY_LABELS[r.category] },
          { label: "Cerita", value: <span className="whitespace-pre-line">{r.narrative}</span> },
          { label: "Kapan", value: r.whenText ?? "—" },
          { label: "Di mana", value: r.placeText ?? "—" },
          { label: "Siswa", value: r.student ?? "—" },
          { label: "Penanggung jawab", value: r.handlerName ?? "Belum ditentukan" },
          { label: "Nama Anda", value: SAFETY_IDENTITY_LABELS[r.identityMode] },
          { label: "Dihubungi", value: SAFETY_CONTACT_LABELS[r.contactMode] },
        ]} />
      </Section>
      <Section title="Lampiran">
        <Attachments items={r.attachments} />
        {r.canAttach && <FileUploadButton path={`/safety/reports/mine/${r.id}/attachments`} label="Tambah lampiran" hint={`Foto (JPG/PNG) atau PDF, maks. 5 MB, ${SAFETY_ATTACHMENT_MAX_FILES} berkas.`} />}
      </Section>
    </div>
  );
}

export default function MyReportPage(props: PageProps<"/safety/reports/[id]">) {
  return (
    <>
      <PageHeader title="Laporan saya" back={{ href: "/safety/reports", label: "Laporan saya" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
