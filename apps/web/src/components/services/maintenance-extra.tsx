"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MaintenancePlanSchema, PostponePlanSchema, TicketMaterialSchema, UpdateMaintenancePlanSchema, type GenerateDueResult, type MaintenancePlanView } from "@smart-school/contracts";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { apiSend } from "@/lib/api-client";

type Opt = { value: string; label: string };

export function PlanForm({ assets, technicians, today }: { assets: Opt[]; technicians: Opt[]; today: string }) {
  return (
    <InlineForm
      path="/maintenance/plans"
      schema={MaintenancePlanSchema}
      submitLabel="Tambah rencana"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="assetId" label="Aset" required placeholder="Pilih aset…" options={assets} errors={e} />
          <TextField name="title" label="Nama pemeliharaan" required errors={e} placeholder="mis. Servis AC berkala" />
          <SelectField name="assigneeEmployeeId" label="Petugas" placeholder="Ditentukan saat tiket dibuat" options={technicians} errors={e} />
          <TextField name="intervalDays" label="Setiap (hari)" type="number" inputMode="numeric" required defaultValue={90} errors={e} />
          <TextField name="nextDueOn" label="Jatuh tempo pertama" type="date" required defaultValue={today} errors={e} />
          <div className="sm:col-span-2 lg:col-span-3"><TextAreaField name="checklist" label="Daftar periksa" required errors={e} description="Menjadi uraian tiket yang dibuat otomatis." /></div>
        </>
      )}
    />
  );
}

export function PlanEditForm({ plan, technicians }: { plan: MaintenancePlanView; technicians: Opt[] }) {
  return (
    <InlineForm
      method="PUT"
      path={`/maintenance/plans/${plan.id}`}
      schema={UpdateMaintenancePlanSchema}
      submitLabel="Simpan rencana"
      resetOnSuccess={false}
      booleans={["isActive"]}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="title" label="Nama pemeliharaan" required defaultValue={plan.title} errors={e} />
          <TextField name="intervalDays" label="Setiap (hari)" type="number" inputMode="numeric" required defaultValue={plan.intervalDays} errors={e} />
          <SelectField name="assigneeEmployeeId" label="Petugas" placeholder="Belum ditentukan" defaultValue={plan.assignee?.id} options={technicians} errors={e} />
          <div className="sm:col-span-2 lg:col-span-3"><TextAreaField name="checklist" label="Daftar periksa" required defaultValue={plan.checklist} errors={e} /></div>
          <CheckboxField name="isActive" label="Aktif" defaultChecked={plan.isActive} />
        </>
      )}
    />
  );
}

export function PostponeForm({ plan }: { plan: MaintenancePlanView }) {
  return (
    <InlineForm
      path={`/maintenance/plans/${plan.id}/postpone`}
      schema={PostponePlanSchema}
      submitLabel="Tunda"
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="nextDueOn" label="Jatuh tempo baru" type="date" required errors={e} />
          <div className="sm:col-span-2"><TextField name="reason" label="Alasan penundaan" required errors={e} /></div>
        </>
      )}
    />
  );
}

/** Membuat tiket untuk rencana yang jatuh tempo sekarang (selain dijalankan otomatis tiap jam). */
export function GenerateDueButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const run = () =>
    start(async () => {
      setMsg(null);
      const res = await apiSend<GenerateDueResult>("POST", "/maintenance/plans/generate");
      if (!res.ok) return setMsg(res.error.message);
      const skipped = res.data.skipped.map((s) => `${s.plan} (${s.reason})`).join("; ");
      setMsg(`${res.data.created} tiket dibuat.${skipped ? ` Dilewati: ${skipped}` : ""}`);
      router.refresh();
    });
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" disabled={pending} onClick={run}>{pending ? "Memproses…" : "Buat tiket yang jatuh tempo"}</Button>
      {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

export function MaterialForm({ ticketId }: { ticketId: string }) {
  return (
    <InlineForm
      path={`/maintenance/tickets/${ticketId}/materials`}
      schema={TicketMaterialSchema}
      submitLabel="Catat material"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      fields={(e) => (
        <>
          <TextField name="name" label="Material" required errors={e} placeholder="mis. Lampu LED 18W" />
          <TextField name="quantity" label="Jumlah" type="number" inputMode="numeric" required defaultValue={1} errors={e} />
          <TextField name="unit" label="Satuan" required defaultValue="pcs" errors={e} />
          <TextField name="unitCost" label="Harga satuan (Rp)" type="number" inputMode="numeric" required errors={e} />
        </>
      )}
    />
  );
}
