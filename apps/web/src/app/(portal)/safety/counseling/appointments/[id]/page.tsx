import type { Metadata } from "next";
import { Suspense } from "react";
import { COUNSELING_TOPIC_LABELS, ROLE_LABELS, type CounselingAppointmentDetail } from "@smart-school/contracts";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { AppointmentStatusPill, ConfidentialNote, Section } from "@/components/safety/safety-bits";
import { AppointmentActions, CounselingNoteForm } from "@/components/safety/care-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Sesi konseling" };

async function Content({ params }: PageProps<"/safety/counseling/appointments/[id]">) {
  const { id } = await params;
  const res = await apiGet<CounselingAppointmentDetail>(`/counseling/appointments/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const a = res.data;
  const r = a.request;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <ConfidentialNote>Catatan sesi hanya terbaca oleh Anda sebagai konselor penulis. Setiap pembukaan tercatat di log audit.</ConfidentialNote>
      <Section title="Janji" actions={<AppointmentStatusPill s={a.status} />}>
        <DefinitionList items={[
          { label: "Siswa", value: `${r.student.name}${r.student.classCode ? ` (${r.student.classCode})` : ""}` },
          { label: "Waktu", value: `${formatDateTime(a.startsAt)} – ${formatDateTime(a.endsAt)}` },
          { label: "Ruang", value: a.room?.label ?? "—" },
          { label: "Topik", value: COUNSELING_TOPIC_LABELS[r.topic] },
          { label: "Diminta", value: `${r.requesterName} (${ROLE_LABELS[r.requesterRole].toLowerCase()})${r.fromCase ? " · rujukan kasus" : ""}` },
          { label: "Catatan pengaju", value: r.note ?? "—" },
          ...(a.cancelReason ? [{ label: "Alasan batal", value: a.cancelReason }] : []),
        ]} />
        {a.status === "SCHEDULED" && <AppointmentActions id={a.id} />}
      </Section>
      {a.status !== "CANCELLED" && (
        <Section title="Catatan sesi">
          <CounselingNoteForm id={a.id} latest={a.notes[0]?.content ?? ""} />
          {a.notes.length > 1 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">Versi sebelumnya ({a.notes.length - 1})</summary>
              <ol className="mt-2 flex flex-col gap-2">{a.notes.slice(1).map((n) => <li key={n.versionNo} className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Versi {n.versionNo} · {formatDateTime(n.createdAt)}</p><p className="whitespace-pre-line">{n.content}</p></li>)}</ol>
            </details>
          )}
        </Section>
      )}
    </div>
  );
}

export default function AppointmentPage(props: PageProps<"/safety/counseling/appointments/[id]">) {
  return (
    <>
      <PageHeader title="Sesi konseling" back={{ href: "/safety/counseling/appointments", label: "Janji konseling" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
