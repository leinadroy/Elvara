import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import type { LeaveTypeView, MyLeave, LeaveRequestView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { LeaveBadge } from "@/components/staff/r3a-bits";
import { CancelLeave, LeaveRequestForm } from "@/components/staff/r3a-forms";
import { apiGet } from "@/lib/api-server";
import { formatDate } from "@/lib/format";
import { EditToggle } from "@/components/edit-toggle";
import { EditLeaveForm } from "@/components/edit-forms";
import { ActionButton } from "@/components/actions";
import { FileUploadButton } from "@/components/file-upload-button";

/** Lampiran bukti: daftar unduhan; selama menunggu bisa ditambah (maks. 3) dan dihapus. */
function Attachments({ request: r, editable }: { request: LeaveRequestView; editable: boolean }) {
  const missing = r.type.requiresAttachment && !r.attachments.length;
  if (!r.attachments.length && !editable) return null;
  return (
    <span className="mt-1 flex flex-col gap-1">
      {r.attachments.map((a) => (
        <span key={a.id} className="flex flex-wrap items-center gap-2 text-xs">
          <a href={`/api/v1/leave-attachments/${a.id}/content`} className="text-primary underline">{a.fileName}</a>
          {editable && <ActionButton method="DELETE" path={`/me/leave-attachments/${a.id}`} label="Hapus" variant="ghost" size="xs" confirm={`Hapus lampiran ${a.fileName}?`} />}
        </span>
      ))}
      {missing && editable && <span className="text-xs text-primary">{r.type.name} wajib berlampiran bukti (mis. surat dokter) sebelum dapat disetujui.</span>}
      {editable && r.attachments.length < 3 && <FileUploadButton path={`/me/leave-requests/${r.id}/attachments`} label="Unggah lampiran" />}
    </span>
  );
}

export const metadata: Metadata = { title: "Cuti dan izin" };

async function Content() {
  await connection();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [res, types] = await Promise.all([apiGet<MyLeave>("/me/leave"), apiGet<LeaveTypeView[]>("/leave-types")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const l = res.data;
  if (!l.employee) return <EmptyState title="Akun ini tidak terhubung ke data pegawai" />;
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Saldo" className="flex flex-col gap-2">
        <h2 className="font-semibold">Saldo {l.academicYear ? `tahun ajaran ${l.academicYear.name}` : ""}</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {l.balances.map((b) => (
            <li key={b.type.id} className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
              <span className="text-sm text-muted-foreground">{b.type.name}</span>
              <span className="text-2xl font-bold tabular-nums">{b.remaining === null ? "Tanpa kuota" : `${b.remaining} hari`}</span>
              <span className="text-xs text-muted-foreground">Terpakai {b.used}{b.pending ? ` · menunggu ${b.pending}` : ""}{b.type.annualQuotaDays !== null ? ` · kuota ${b.type.annualQuotaDays}` : ""}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="font-semibold">Ajukan cuti/izin</h2>
        {types.ok && types.data.length ? <LeaveRequestForm types={types.data.map((t) => ({ value: t.id, label: t.requiresAttachment ? `${t.name} (wajib lampiran)` : t.name }))} today={today} /> : <p className="text-sm text-muted-foreground">Belum ada jenis cuti yang aktif.</p>}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Pengajuan saya</h2>
        {l.requests.length ? (
          <ul className="flex flex-col divide-y rounded-2xl border bg-card">
            {l.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-3 p-4 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{r.type.name}</span> · {formatDate(r.startDate)}{r.endDate !== r.startDate ? ` – ${formatDate(r.endDate)}` : ""} · {r.days} hari
                  <span className="block text-xs text-muted-foreground">{r.reason}{r.decisionNote ? ` · Catatan: ${r.decisionNote}` : ""}{r.cancelReason ? ` · Dibatalkan: ${r.cancelReason}` : ""}</span>
                  <Attachments request={r} editable={r.status === "PENDING"} />
                </span>
                <LeaveBadge status={r.status} />
                {r.status === "PENDING" && <CancelLeave id={r.id} needsReason={false} />}
                {r.status === "PENDING" && types.ok && <EditToggle><EditLeaveForm request={r} types={types.data.map((t) => ({ value: t.id, label: t.name }))} /></EditToggle>}
              </li>
            ))}
          </ul>
        ) : <EmptyState title="Belum ada pengajuan" />}
      </section>
    </div>
  );
}

export default function MyLeavePage() {
  return (
    <>
      <PageHeader title="Cuti dan izin" description="Hari dihitung dari hari kerja Anda di luar libur sekolah. Pengajuan diputuskan pimpinan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
