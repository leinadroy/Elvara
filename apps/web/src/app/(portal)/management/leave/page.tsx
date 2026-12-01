import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LEAVE_STATUS_LABELS, type LeaveRequestView, type LeaveStatus } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { LeaveBadge } from "@/components/staff/r3a-bits";
import { CancelLeave, DecisionButtons } from "@/components/staff/r3a-forms";
import { apiGet, flatParams, getMe } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Persetujuan cuti" };
const BASE = "/management/leave";
const TABS: LeaveStatus[] = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"];

async function Content({ searchParams }: PageProps<"/management/leave">) {
  const sp = flatParams(await searchParams);
  const status = (TABS as string[]).includes(sp.status ?? "") ? (sp.status as LeaveStatus) : "PENDING";
  const [res, me] = await Promise.all([apiGet<LeaveRequestView[]>(`/leave-requests?status=${status}`), getMe()]);
  const canCover = me.permissions.includes("curriculum:manage");
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Status" className="flex flex-wrap gap-4 text-sm">
        {TABS.map((t) => <Link key={t} href={`${BASE}?status=${t}`} aria-current={t === status ? "page" : undefined} className={t === status ? "font-semibold underline" : "text-primary underline"}>{LEAVE_STATUS_LABELS[t]}</Link>)}
      </nav>
      {!res.ok ? <ApiErrorState status={res.status} error={res.error} /> : !res.data.length ? <EmptyState title={`Tidak ada pengajuan berstatus ${LEAVE_STATUS_LABELS[status].toLowerCase()}`} /> : (
        <ul className="flex flex-col gap-3">
          {res.data.map((r) => (
            <li key={r.id} className="grid gap-3 rounded-2xl border bg-card p-4 text-sm md:grid-cols-[1fr_auto]">
              <div className="flex flex-col gap-1">
                <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.employee.fullName}</span><span className="text-muted-foreground">{r.employee.position}</span><LeaveBadge status={r.status} /></p>
                <p>{r.type.name} · {formatDate(r.startDate)}{r.endDate !== r.startDate ? ` – ${formatDate(r.endDate)}` : ""} · <span className="font-medium">{r.days} hari kerja</span></p>
                <p className="text-muted-foreground">Alasan: {r.reason}</p>
                {r.employee.isTeacher && r.affectedLessons > 0 && (
                  <p className="text-primary">
                    {r.affectedLessons} pertemuan mengajar terdampak.{" "}
                    {canCover && (r.status === "PENDING" || r.status === "APPROVED") ? <Link href="/academics/substitutes" className="underline">Atur guru pengganti</Link> : "Kurikulum menetapkan guru pengganti setelah cuti disetujui."}
                  </p>
                )}
                {r.decisionNote && <p className="text-muted-foreground">Catatan: {r.decisionNote}</p>}
                {r.cancelReason && <p className="text-muted-foreground">Dibatalkan: {r.cancelReason}</p>}
                {r.attachments.length > 0 && (
                  <p className="flex flex-wrap gap-2">Lampiran: {r.attachments.map((a) => <a key={a.id} href={`/api/v1/leave-attachments/${a.id}/content`} className="text-primary underline">{a.fileName}</a>)}</p>
                )}
                {r.type.requiresAttachment && !r.attachments.length && r.status === "PENDING" && <p className="text-primary">Wajib lampiran bukti: belum diunggah, belum dapat disetujui.</p>}
                <p className="text-xs text-muted-foreground">Diajukan {formatDateTime(r.createdAt)}</p>
              </div>
              {r.status === "PENDING" && <DecisionButtons path={`/leave-requests/${r.id}/decision`} subject={`${r.type.name} ${r.employee.fullName}`} />}
              {r.status === "APPROVED" && <CancelLeave id={r.id} needsReason />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function LeaveApprovalPage(props: PageProps<"/management/leave">) {
  return (
    <>
      <PageHeader title="Persetujuan cuti" description="Cuti yang melebihi kuota ditolak sistem. Pengajuan sendiri diputuskan pimpinan lain." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
