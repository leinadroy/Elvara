import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { COUNSELING_TOPIC_LABELS, type CounselingAppointmentStatus, type CounselingTopic } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AppointmentStatusPill } from "@/components/safety/safety-bits";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Janji konseling" };

type Row = { id: string; startsAt: string; endsAt: string; room: string | null; status: CounselingAppointmentStatus; topic: CounselingTopic; student: { name: string; classCode: string | null } };
const time = new Intl.DateTimeFormat("id-ID", { timeStyle: "short", timeZone: "Asia/Jakarta" });

async function Content() {
  const res = await apiGet<Row[]>("/counseling/appointments");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.length) return <EmptyState title="Tidak ada janji 14 hari ke depan" description="Jadwalkan permintaan dari Antrean konseling." />;
  return (
    <ul className="mx-auto flex w-full max-w-3xl flex-col gap-2">
      {res.data.map((a) => (
        <li key={a.id}>
          <Link href={`/safety/counseling/appointments/${a.id}`} className="flex flex-wrap items-center gap-2 rounded-xl border p-3 hover:bg-muted">
            <strong>{formatDateTime(a.startsAt)}–{time.format(new Date(a.endsAt))}</strong>
            <AppointmentStatusPill s={a.status} />
            <span>{a.student.name}{a.student.classCode ? ` (${a.student.classCode})` : ""}</span>
            <span className="text-sm text-muted-foreground">{COUNSELING_TOPIC_LABELS[a.topic]}{a.room ? ` · ${a.room}` : ""}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function AppointmentsPage() {
  return (
    <>
      <PageHeader title="Janji konseling" description="Janji Anda hari ini sampai 14 hari ke depan." back={{ href: "/safety/counseling", label: "Antrean konseling" }} />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
