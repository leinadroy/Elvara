import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HEALTH_COMPLAINT_LABELS, HEALTH_OUTCOME_LABELS, type HealthVisitView } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Pill, Section } from "@/components/safety/safety-bits";
import { CloseVisitForm, NewVisitForm } from "@/components/safety/care-forms";
import { apiGet, flatParams } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Kunjungan ruang kesehatan" };

const time = new Intl.DateTimeFormat("id-ID", { timeStyle: "short", timeZone: "Asia/Jakarta" });
const who = (v: HealthVisitView) => `${v.student.name}${v.student.classCode ? ` (${v.student.classCode})` : ""}`;

async function Content({ searchParams }: PageProps<"/health/visits">) {
  const sp = flatParams(await searchParams);
  const res = await apiGet<{ date: string | null; inUks: HealthVisitView[]; visits: HealthVisitView[] }>(`/health/visits${sp.date ? `?date=${sp.date}` : ""}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Section title="Catat kunjungan"><NewVisitForm /></Section>
      <Section title={`Di ruang kesehatan sekarang (${d.inUks.length})`}>
        {!d.inUks.length ? <p className="text-sm text-muted-foreground">Tidak ada siswa di ruang kesehatan.</p> : (
          <ul className="flex flex-col gap-3">
            {d.inUks.map((v) => (
              <li key={v.id} className="flex flex-col gap-2 rounded-lg border p-3">
                <span className="flex flex-wrap items-center gap-2"><Link href={`/health/visits/${v.id}`} className="font-semibold text-primary underline">{who(v)}</Link><Pill tone="warn">{HEALTH_COMPLAINT_LABELS[v.complaint]}</Pill><span className="text-sm text-muted-foreground">datang {time.format(new Date(v.arrivedAt))}</span></span>
                <CloseVisitForm v={v} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={`Selesai ${d.date ? formatDate(d.date) : ""} (${d.visits.length})`} actions={<form action="/health/visits" className="flex items-center gap-2 text-sm"><input type="date" name="date" defaultValue={d.date ?? ""} className="h-9 rounded-lg border bg-background px-2" /><button type="submit" className="h-9 rounded-lg border px-3">Lihat</button></form>}>
        {!d.visits.length ? <p className="text-sm text-muted-foreground">Belum ada kunjungan selesai.</p> : (
          <ul className="flex flex-col gap-1 text-sm">
            {d.visits.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/health/visits/${v.id}`} className="text-primary underline">{who(v)}</Link>
                <span className="text-muted-foreground">{time.format(new Date(v.arrivedAt))}–{v.leftAt ? time.format(new Date(v.leftAt)) : ""} · {HEALTH_COMPLAINT_LABELS[v.complaint]} · {v.outcome ? HEALTH_OUTCOME_LABELS[v.outcome] : ""}</span>
                {v.guardianNotifiedAt && <Pill tone="info">Wali diberi tahu</Pill>}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

export default function HealthVisitsPage(props: PageProps<"/health/visits">) {
  return (
    <>
      <PageHeader title="Kunjungan ruang kesehatan" description="Keluhan dan tindakan hanya terbaca petugas ruang kesehatan. Wali otomatis diberi tahu bila siswa dipulangkan atau dirujuk." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
