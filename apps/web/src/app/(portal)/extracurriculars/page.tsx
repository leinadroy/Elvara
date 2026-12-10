import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EXTRACURRICULAR_STATUS_LABELS, type ExtracurricularOptions, type ExtracurricularView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { ExtracurricularForm } from "@/components/services/extracurricular-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Ekstrakurikuler" };

async function Content() {
  const [res, me] = await Promise.all([apiGet<ExtracurricularView[]>("/extracurriculars"), getMe()]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const coordinator = me.permissions.includes("extracurricular:manage");
  const options = coordinator ? await apiGet<ExtracurricularOptions>("/extracurriculars/options") : null;
  return (
    <div className="flex flex-col gap-4">
      {coordinator && options?.ok && (
        <Section title="Buat ekstrakurikuler" description="Ekstrakurikuler dibuat untuk tahun ajaran aktif dengan status draf. Buka pendaftaran dari halaman ekstrakurikulernya.">
          <ExtracurricularForm rooms={options.data.rooms.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))} />
        </Section>
      )}
      {!res.data.length ? (
        <EmptyState title={coordinator ? "Belum ada ekstrakurikuler tahun ajaran ini" : "Anda belum ditugaskan sebagai pembina"} description={coordinator ? "Buat ekstrakurikuler lewat form di atas, lalu buka pendaftarannya." : undefined} />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {res.data.map((x) => (
            <li key={x.id} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <Link href={`/extracurriculars/${x.id}`} className="font-medium text-primary underline">{x.name}</Link>
                <StatusPill tone={x.status === "OPEN" ? "ok" : x.status === "DRAFT" ? "module" : "muted"}>{EXTRACURRICULAR_STATUS_LABELS[x.status]}</StatusPill>
                {x.myRole === "COACH" && <StatusPill>Pembina</StatusPill>}
                {x.requiresConsent && <StatusPill>Wajib izin wali</StatusPill>}
              </p>
              <p className="text-muted-foreground">{x.category}{x.scheduleText ? ` · ${x.scheduleText}` : ""}{x.room ? ` · ${x.room.code}` : ""}</p>
              <p>{x.counts.accepted}/{x.capacity} peserta · {x.counts.applied} menunggu{x.counts.waitlisted ? ` · ${x.counts.waitlisted} daftar tunggu` : ""}</p>
              <p className="text-xs text-muted-foreground">Pembina: {x.coaches.map((c) => c.fullName).join(", ") || "belum ada"}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ExtracurricularsPage() {
  return (
    <>
      <PageHeader title="Ekstrakurikuler" description="Kelola ekstrakurikuler, pendaftar, dan kehadiran latihan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
