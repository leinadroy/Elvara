import type { Metadata } from "next";
import { Suspense } from "react";
import { COUNSELING_TOPIC_LABELS, type CounselingOptions, type CounselingRequestView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { CounselingStatusPill, Section } from "@/components/safety/safety-bits";
import { CancelCounselingButton, CounselingRequestForm } from "@/components/safety/care-forms";
import { apiGet, getMe } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Konseling" };

async function Content() {
  const [me, res, opts] = await Promise.all([getMe(), apiGet<CounselingRequestView[]>("/counseling/requests/mine"), apiGet<CounselingOptions>("/counseling/options")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const pick = me.activeRole === "STUDENT" ? "self" : me.activeRole === "GUARDIAN" ? "child" : "search";
  const canRequest = me.permissions.includes("counseling:request");
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {canRequest && opts.ok && (
        <Section title={pick === "self" ? "Minta sesi dengan konselor" : pick === "child" ? "Minta konseling untuk anak" : "Rujuk siswa ke konseling"}>
          <CounselingRequestForm options={opts.data} pickStudent={pick} />
        </Section>
      )}
      <Section title="Permintaan">
        {!res.data.length ? <EmptyState title="Belum ada permintaan" /> : (
          <ul className="flex flex-col gap-2">
            {res.data.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 rounded-lg border p-3 text-sm">
                <span className="flex flex-wrap items-center gap-2"><strong>{r.student.name}</strong><CounselingStatusPill s={r.status} /><span>{COUNSELING_TOPIC_LABELS[r.topic]}</span></span>
                {r.status === "SCHEDULED" && r.appointment && <span>Jadwal: <strong>{formatDateTime(r.appointment.startsAt)}</strong>{r.appointment.room ? ` di ${r.appointment.room}` : ""}{r.counselorName ? ` bersama ${r.counselorName}` : ""}</span>}
                {r.status === "DECLINED" && r.declineReason && <span>Alasan: {r.declineReason}</span>}
                <span className="text-xs text-muted-foreground">Diminta {r.requesterName} · {formatDateTime(r.createdAt)}</span>
                {r.can.cancel && <CancelCounselingButton id={r.id} />}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

export default function MyCounselingPage() {
  return (
    <>
      <PageHeader title="Konseling" description="Minta sesi dengan guru bimbingan konseling. Isi sesi tidak dibagikan ke pihak lain." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
