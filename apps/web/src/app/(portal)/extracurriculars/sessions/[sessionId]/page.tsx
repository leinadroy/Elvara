import type { Metadata } from "next";
import { Suspense } from "react";
import type { ExSessionDetail } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AttendanceSheet } from "@/components/services/extracurricular-forms";
import { weekdayOf } from "@/components/staff/r3a-bits";
import { apiGet } from "@/lib/api-server";
import { formatDate } from "@/lib/format";
import { EditToggle } from "@/components/edit-toggle";
import { EditSessionForm } from "@/components/edit-forms";

export const metadata: Metadata = { title: "Kehadiran latihan" };

async function Content({ params }: PageProps<"/extracurriculars/sessions/[sessionId]">) {
  const { sessionId } = await params;
  const res = await apiGet<ExSessionDetail>(`/extracurricular-sessions/${sessionId}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { session: s, extracurricular } = res.data;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        <span className="font-medium">{extracurricular.name}</span> · {weekdayOf(s.date)}, {formatDate(s.date)} · {s.startTime}–{s.endTime}{s.topic ? ` · ${s.topic}` : ""}
      </p>
      {res.data.clashes.length > 0 && (
        <div role="note" className="rounded-2xl border border-primary bg-card p-3 text-sm">
          <p className="font-medium text-primary">Bentrok dengan jadwal kelas ({res.data.clashes.length} peserta)</p>
          <ul className="list-disc pl-5 text-xs">{res.data.clashes.map((c) => <li key={c}>{c}</li>)}</ul>
          <p className="text-xs text-muted-foreground">Hanya peringatan. Pertimbangkan mengubah jam sesi.</p>
        </div>
      )}
      <EditToggle label="Ubah jadwal sesi" size="sm"><EditSessionForm session={s} /></EditToggle>
      {res.data.canRecord ? (
        <AttendanceSheet detail={res.data} />
      ) : (
        <p role="note" className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
          Kehadiran baru bisa dicatat pada hari latihan, {formatDate(s.date)}. Peserta yang diterima: {res.data.roster.length} orang.
        </p>
      )}
    </div>
  );
}

export default async function SessionPage(props: PageProps<"/extracurriculars/sessions/[sessionId]">) {
  return (
    <>
      <PageHeader title="Kehadiran latihan" description="Catat hadir, izin, atau alpa untuk peserta yang diterima." back={{ href: "/extracurriculars", label: "Ekstrakurikuler" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
