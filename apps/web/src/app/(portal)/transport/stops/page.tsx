import type { Metadata } from "next";
import { Suspense } from "react";
import type { TransportStopView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { EditStop, StopForm } from "@/components/transport/transport-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Halte" };

async function Content() {
  const res = await apiGet<TransportStopView[]>("/transport/stops");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Tambah halte" description="Titik bersama (nama jalan atau penanda), bukan alamat rumah."><StopForm /></Section>
      {!res.data.length ? <EmptyState title="Belum ada halte" /> : (
        <ul className="flex flex-col gap-2">
          {res.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card p-3">
              <span className="flex flex-col"><span className="font-medium">{s.name}</span>{s.landmark && <span className="text-sm text-muted-foreground">{s.landmark}</span>}</span>
              <span className="flex items-center gap-2"><StatusPill tone={s.isActive ? "ok" : "muted"}>{s.isActive ? "Aktif" : "Nonaktif"}</StatusPill><EditStop s={s} /></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Halte" description="Halte dipakai rute dan pendaftaran antar-jemput." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
