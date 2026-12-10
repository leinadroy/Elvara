import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { FileText, Lock } from "lucide-react";
import {
  ALARM_KIND_LABELS,
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_PARTY_KIND_LABELS,
  INCIDENT_PARTY_ROLE_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TRIAGE_TARGET_LABELS,
  type AlarmKind,
  type IncidentDetail,
  type IncidentEventView,
} from "@smart-school/contracts";
import { FileUploadButton } from "@/components/file-upload-button";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { IncidentLevelBadge, IncidentStatusBadge, ReferralBadge, incidentPlace } from "@/components/security/incident-bits";
import { IncidentActions, NotifyGuardians, PartyForm, RemovePartyButton } from "@/components/security/incident-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Rincian insiden" };

const EVENT_LABELS: Record<string, string> = {
  REPORTED: "Dilaporkan",
  TRIAGED: "Dipilah",
  NOTE: "Catatan tindakan",
  RESOLVED: "Diselesaikan",
  REOPENED: "Dibuka kembali",
  REFERRAL_SET: "Ditandai perlu rujukan keselamatan siswa",
  REFERRAL_CLEARED: "Tanda rujukan dicabut",
  PARTY_ADDED: "Pihak terlibat ditambahkan",
  PARTY_REMOVED: "Pihak terlibat dihapus",
  ATTACHMENT_ADDED: "Bukti diunggah",
  TICKET_CREATED: "Tiket perbaikan dibuat",
};

function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const Restricted = () => (
  <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4" aria-hidden="true" />Dibatasi: insiden ini bertanda rujukan keselamatan siswa.</p>
);

function eventText(e: IncidentEventView) {
  const label = EVENT_LABELS[e.action] ?? e.action;
  const change = e.toStatus && e.fromStatus !== e.toStatus && e.action === "NOTE" ? ` (status: ${INCIDENT_STATUS_LABELS[e.toStatus]})` : "";
  return label + change;
}

async function Content({ params, searchParams }: PageProps<"/security/incidents/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const res = await apiGet<IncidentDetail>(`/security/incidents/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  const [handlers, locs] = await Promise.all([
    d.can.triage ? apiGet<{ userId: string; name: string; position: string; security: boolean }[]>("/security/incidents/handler-options") : Promise.resolve(null),
    d.can.ticket ? apiGet<{ id: string; name: string; rooms: { id: string; code: string; name: string }[] }[]>("/security/incidents/location-options") : Promise.resolve(null),
  ]);
  const rooms = locs?.ok ? locs.data.flatMap((b) => b.rooms.map((r) => ({ value: r.id, label: `${r.code} · ${r.name} (${b.name})` }))) : [];
  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="flex flex-col gap-4">
        {sp.baru === "1" && <p role="status" className="rounded-2xl border border-emerald-600/40 bg-emerald-50 p-4 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">Laporan {d.incidentNo} terkirim. Koordinator sudah diberi tahu.</p>}
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <div className="flex flex-wrap gap-1">
            <IncidentLevelBadge level={d.level} />
            <IncidentStatusBadge status={d.status} overdue={d.overdue} />
            {d.referral && <ReferralBadge />}
          </div>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
            <div><dt className="inline text-muted-foreground">Kategori: </dt><dd className="inline">{INCIDENT_CATEGORY_LABELS[d.category]}</dd></div>
            <div><dt className="inline text-muted-foreground">Lokasi: </dt><dd className="inline">{incidentPlace(d)}</dd></div>
            <div><dt className="inline text-muted-foreground">Kejadian: </dt><dd className="inline">{formatDateTime(d.occurredAt)}</dd></div>
            <div><dt className="inline text-muted-foreground">Dilaporkan: </dt><dd className="inline">{formatDateTime(d.reportedAt)} · {d.reporter}</dd></div>
            <div><dt className="inline text-muted-foreground">Penangan: </dt><dd className="inline">{d.handler?.name ?? "Belum ditugaskan"}</dd></div>
            <div><dt className="inline text-muted-foreground">Target pemilahan: </dt><dd className="inline">{INCIDENT_TRIAGE_TARGET_LABELS[d.level]}, sampai {formatDateTime(d.triageDueAt)}{d.triagedAt ? ` · dipilah ${formatDateTime(d.triagedAt)}` : ""}</dd></div>
            {d.alarm && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Dari alarm: </dt><dd className="inline"><Link href="/security/alarms?status=CLOSED" className="text-primary underline">{ALARM_KIND_LABELS[d.alarm.kind as AlarmKind]}, {formatDateTime(d.alarm.occurredAt)}</Link></dd></div>}
            {d.can.footage && <div className="sm:col-span-2"><Link href={`/security/footage-requests?incident=${d.id}`} className="text-primary underline">Minta rekaman CCTV untuk insiden ini</Link></div>}
            {d.maintenanceTicket && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Tiket perbaikan: </dt><dd className="inline"><Link href={`/maintenance/tickets/${d.maintenanceTicket.id}`} className="text-primary underline">{d.maintenanceTicket.ticketNo}</Link></dd></div>}
          </dl>
        </section>
        <Block title="Uraian">
          {d.restricted ? <Restricted /> : (
            <div className="flex flex-col gap-3 text-sm">
              <p className="whitespace-pre-line">{d.description}</p>
              {d.initialAction && <div><p className="font-medium">Tindakan awal</p><p className="whitespace-pre-line">{d.initialAction}</p></div>}
              {d.resolutionSummary && <div><p className="font-medium">Ringkasan penyelesaian</p><p className="whitespace-pre-line">{d.resolutionSummary}</p></div>}
            </div>
          )}
        </Block>
        <Block title="Pihak terlibat">
          {d.parties === null ? <Restricted /> : (
            <>
              {d.parties.length ? (
                <ul className="flex flex-col divide-y text-sm">
                  {d.parties.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span><span className="font-medium">{p.name}</span>{p.detail ? <span className="text-muted-foreground"> · {p.detail}</span> : null}<span className="block text-xs text-muted-foreground">{INCIDENT_PARTY_KIND_LABELS[p.kind]} · {INCIDENT_PARTY_ROLE_LABELS[p.role]}{p.note ? ` · ${p.note}` : ""}</span></span>
                      <span className="flex flex-wrap items-center gap-2">
                        {d.can.parties && !p.guardians?.notifiedAt && <RemovePartyButton incidentId={d.id} partyId={p.id} name={p.name} />}
                        {p.guardians?.canNotify && <NotifyGuardians incidentId={d.id} partyId={p.id} name={p.name} recipients={p.guardians.recipients ?? 0} />}
                      </span>
                      {p.guardians?.recipients === 0 && <span className="w-full text-xs text-muted-foreground">Belum ada akun wali aktif untuk siswa ini, jadi pemberitahuan tidak bisa dikirim lewat aplikasi.</span>}
                      {p.guardians?.notifiedAt && <span className="w-full text-xs text-muted-foreground">Wali diberi tahu {formatDateTime(p.guardians.notifiedAt)} oleh {p.guardians.notifiedBy}{p.guardians.message ? `: “${p.guardians.message}”` : ""}</span>}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Belum ada pihak terlibat.</p>}
              {d.can.parties && <PartyForm incidentId={d.id} />}
            </>
          )}
        </Block>
        <Block title="Bukti">
          {d.attachments === null ? <Restricted /> : (
            <>
              {d.attachments.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {d.attachments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2">
                      <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                      <a href={`/api/v1/security/incident-attachments/${a.id}/content`} className="text-primary underline">{a.fileName}</a>
                      <span className="text-xs text-muted-foreground">{Math.ceil(a.sizeBytes / 1024)} KB · {a.uploadedBy} · {formatDateTime(a.uploadedAt)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Belum ada bukti.</p>}
              {d.can.attachments && d.attachments.length < 5 && <FileUploadButton path={`/security/incidents/${d.id}/attachments`} label="Unggah bukti" />}
              <p className="text-xs text-muted-foreground">Foto atau berkas JPG, PNG, PDF, maks. 5 MB, 5 berkas per insiden. Setiap unduhan tercatat.</p>
            </>
          )}
        </Block>
        <Block title="Riwayat">
          <ol className="flex flex-col gap-2 text-sm">
            {d.events.map((e) => (
              <li key={e.id} className="border-l-2 pl-3">
                <p><span className="font-medium">{eventText(e)}</span> <span className="text-muted-foreground">· {e.actor} · {formatDateTime(e.at)}</span></p>
                {e.note && <p className="whitespace-pre-line text-muted-foreground">{e.note}</p>}
              </li>
            ))}
          </ol>
        </Block>
      </div>
      <aside className="flex flex-col gap-4">
        <IncidentActions d={d} handlers={handlers?.ok ? handlers.data : null} rooms={rooms} />
      </aside>
    </div>
  );
}

export default function IncidentPage(props: PageProps<"/security/incidents/[id]">) {
  return (
    <>
      <PageHeader title="Rincian insiden" description="Uraian, pihak terlibat, bukti, dan penanganan insiden." back={{ href: "/security/incidents", label: "Insiden keamanan" }} />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
