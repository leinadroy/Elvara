import type { Metadata } from "next";
import { Suspense } from "react";
import { EMERGENCY_KIND_LABELS, EMERGENCY_STATUS_LABELS, type EmergencyView } from "@smart-school/contracts";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { DrillPill, HelpContacts, Section, SosStatusPill } from "@/components/safety/safety-bits";
import { AutoRefresh, SosActions, SosCancelButton } from "@/components/safety/safety-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "SOS" };

const ACTIONS: Record<string, string> = { SENT: "Terkirim ke sistem", ACK: "Diakui", RESPOND: "Petugas menuju lokasi", RESOLVE: "Ditutup", CANCEL_REQUESTED: "Pengirim minta batal", ESCALATED: "Dieskalasi ke kepala sekolah dan admin" };
const STEPS = ["SENT", "ACKNOWLEDGED", "RESPONDING", "RESOLVED"] as const;

async function Content({ params }: PageProps<"/safety/emergencies/[id]">) {
  const { id } = await params;
  const res = await apiGet<EmergencyView>(`/safety/emergencies/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const e = res.data;
  const open = e.status === "SENT" || e.status === "ACKNOWLEDGED" || e.status === "RESPONDING";
  const step = STEPS.indexOf(e.status as (typeof STEPS)[number]);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {open && <AutoRefresh seconds={8} />}
      <div className="flex flex-wrap items-center gap-2"><strong className="text-lg">{e.requestNo}</strong><SosStatusPill s={e.status} />{e.drill && <DrillPill />}</div>
      <ol aria-label="Status SOS" className="grid grid-cols-4 gap-1 text-center text-xs">
        {STEPS.map((s, i) => (
          <li key={s} className={`rounded-lg border px-1 py-2 ${i <= step ? "border-[var(--module)] bg-[var(--module-tint)] font-semibold" : "text-muted-foreground"}`}>
            {EMERGENCY_STATUS_LABELS[s]}{s === "ACKNOWLEDGED" && e.acknowledgedBy ? ` (${e.acknowledgedBy})` : ""}
          </li>
        ))}
      </ol>
      {e.showFallback && <HelpContacts contacts={e.helpContacts} title="Belum ada petugas yang mengakui. Hubungi sekarang:" />}
      {e.canRespond && <Section title="Tindakan petugas"><SosActions e={e} /></Section>}
      <Section title="Rincian">
        <DefinitionList items={[
          { label: "Jenis", value: EMERGENCY_KIND_LABELS[e.kind] },
          { label: "Tempat", value: [e.building, e.placeText].filter(Boolean).join(", ") || "—" },
          { label: "Catatan", value: e.note ?? "—" },
          ...(e.requester ? [{ label: "Pengirim", value: `${e.requester.name}${e.requester.classCode ? ` (${e.requester.classCode})` : ""}` }] : []),
          { label: "Dikirim", value: formatDateTime(e.createdAt) },
          ...(e.outcome ? [{ label: "Hasil", value: e.outcome }] : []),
        ]} />
      </Section>
      <Section title="Riwayat">
        <ol className="flex flex-col gap-1 text-sm">
          {e.events.map((x, i) => <li key={i}><span className="text-muted-foreground">{formatDateTime(x.createdAt)}</span> · {ACTIONS[x.action] ?? x.action}{x.actorName ? ` · ${x.actorName}` : ""}{x.note ? `: ${x.note}` : ""}</li>)}
        </ol>
      </Section>
      {e.mine && open && !e.cancelRequestedAt && <SosCancelButton id={e.id} />}
    </div>
  );
}

export default function SosDetailPage(props: PageProps<"/safety/emergencies/[id]">) {
  return (
    <>
      <PageHeader title="SOS" back={{ href: "/safety/emergencies", label: "SOS" }} />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
