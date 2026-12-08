import type { Metadata } from "next";
import { Suspense } from "react";
import { COUNSELING_TOPIC_LABELS, ROLE_LABELS, type CounselingOptions, type CounselingRequestView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { CounselingStatusPill, Pill } from "@/components/safety/safety-bits";
import { ScheduleForm } from "@/components/safety/care-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Antrean konseling" };

async function Content() {
  const [res, opts] = await Promise.all([apiGet<CounselingRequestView[]>("/counseling/queue"), apiGet<CounselingOptions>("/counseling/options")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.length) return <EmptyState title="Tidak ada permintaan" description="Permintaan konseling baru dari siswa, wali, dan guru muncul di sini." />;
  const rooms = opts.ok ? opts.data.rooms : [];
  return (
    <ul className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      {res.data.map((r) => (
        <li key={r.id} className="flex flex-col gap-2 rounded-xl border p-3">
          <span className="flex flex-wrap items-center gap-2">
            <strong>{r.student.name}</strong>{r.student.classCode && <span className="text-sm text-muted-foreground">{r.student.classCode}</span>}
            <CounselingStatusPill s={r.status} />{r.fromCase && <Pill tone="info">Rujukan kasus</Pill>}
          </span>
          <span className="text-sm">Topik: {COUNSELING_TOPIC_LABELS[r.topic].toLowerCase()} · diminta {r.requesterName} ({ROLE_LABELS[r.requesterRole].toLowerCase()}) · {formatDateTime(r.createdAt)}</span>
          {r.preferredText && <span className="text-sm">Waktu yang cocok: {r.preferredText}</span>}
          {r.note && <p className="whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{r.note}</p>}
          {r.appointment && r.status === "SCHEDULED" && <span className="text-sm">Janji: {formatDateTime(r.appointment.startsAt)}{r.appointment.room ? ` · ${r.appointment.room}` : ""}</span>}
          {r.can.schedule && <ScheduleForm r={r} rooms={rooms} />}
        </li>
      ))}
    </ul>
  );
}

export default function CounselingQueuePage() {
  return (
    <>
      <PageHeader title="Antrean konseling" description="Jadwalkan tanpa bentrok dengan janji Anda yang lain, atau tolak dengan alasan." actions={<LinkButton href="/safety/counseling/appointments" variant="outline">Janji saya</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
