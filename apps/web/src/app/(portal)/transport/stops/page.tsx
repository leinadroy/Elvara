import type { Metadata } from "next";
import { Suspense } from "react";
import { STOP_PROPOSAL_STATUS_LABELS, type StopProposalView, type TransportStopView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { EditStop, StopForm, StopProposalDecision } from "@/components/transport/transport-forms";
import { formatDateTime } from "@/lib/format";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Halte" };

async function Content() {
  const [res, proposals] = await Promise.all([apiGet<TransportStopView[]>("/transport/stops"), apiGet<StopProposalView[]>("/transport/stop-proposals")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const list = proposals.ok ? proposals.data : [];
  const pending = list.filter((p) => p.status === "PENDING");
  const decided = list.filter((p) => p.status !== "PENDING").slice(0, 10);
  return (
    <div className="flex flex-col gap-4">
      {list.length > 0 && (
        <Section title={`Usulan halte dari wali${pending.length ? ` (${pending.length} menunggu)` : ""}`} description="Buat halte dari usulan (nama dan penanda boleh disunting), lalu tambahkan ke versi rute. Wali diberi tahu keputusannya.">
          {pending.length ? (
            <ul className="flex flex-col gap-2">
              {pending.map((p) => (
                <li key={p.id} className="flex flex-col gap-2 rounded-xl border p-3">
                  <span className="flex flex-col text-sm">
                    <span className="font-medium">{p.name}{p.landmark ? <span className="font-normal text-muted-foreground"> · {p.landmark}</span> : null}</span>
                    <span className="text-muted-foreground">Untuk {p.student.fullName} · diusulkan {p.proposedBy}, {formatDateTime(p.createdAt)}</span>
                    {p.note && <span>Catatan: {p.note}</span>}
                  </span>
                  <StopProposalDecision p={p} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Tidak ada usulan yang menunggu.</p>}
          {decided.length > 0 && (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {decided.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-2"><span>{p.name} · {p.student.fullName}{p.decisionNote ? <span className="text-muted-foreground"> · {p.decisionNote}</span> : null}</span><StatusPill tone={p.status === "APPROVED" ? "ok" : "bad"}>{STOP_PROPOSAL_STATUS_LABELS[p.status]}</StatusPill></li>)}
            </ul>
          )}
        </Section>
      )}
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
