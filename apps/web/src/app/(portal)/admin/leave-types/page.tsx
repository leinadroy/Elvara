import type { Metadata } from "next";
import { Suspense } from "react";
import type { LeaveTypeView } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { LeaveTypeForm } from "@/components/staff/r3a-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Jenis cuti" };

async function Content() {
  const res = await apiGet<LeaveTypeView[]>("/leave-types?all=1");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="font-semibold">Jenis baru</h2>
        <LeaveTypeForm />
      </section>
      {res.data.length ? (
        <ul className="flex flex-col divide-y rounded-2xl border bg-card">
          {res.data.map((t) => (
            <li key={t.id} className={`flex flex-wrap items-center gap-3 p-4 text-sm ${t.isActive ? "" : "text-muted-foreground"}`}>
              <span className="min-w-0 flex-1"><span className="font-medium">{t.name}</span> <span className="text-xs text-muted-foreground">{t.code}</span><span className="block text-xs text-muted-foreground">{t.annualQuotaDays === null ? "Tanpa kuota" : `Kuota ${t.annualQuotaDays} hari per tahun ajaran`}{t.requiresAttachment ? " · wajib lampiran" : ""}{t.isActive ? "" : " · nonaktif"}</span></span>
              <ActionButton method="PUT" path={`/leave-types/${t.id}`} body={{ code: t.code, name: t.name, annualQuotaDays: t.annualQuotaDays, isActive: t.isActive, requiresAttachment: !t.requiresAttachment }} label={t.requiresAttachment ? "Lampiran tidak wajib" : "Wajibkan lampiran"} variant="ghost" />
              <ActionButton method="PUT" path={`/leave-types/${t.id}`} body={{ code: t.code, name: t.name, annualQuotaDays: t.annualQuotaDays, isActive: !t.isActive, requiresAttachment: t.requiresAttachment }} label={t.isActive ? "Nonaktifkan" : "Aktifkan"} variant="ghost" />
            </li>
          ))}
        </ul>
      ) : <EmptyState title="Belum ada jenis cuti" />}
    </div>
  );
}

export default function LeaveTypesPage() {
  return (
    <>
      <PageHeader title="Jenis cuti dan izin" description="Kuota dihitung per tahun ajaran aktif. Jenis yang dinonaktifkan tidak bisa diajukan, riwayatnya tetap ada." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
