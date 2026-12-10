"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  CoachSchema,
  EX_ATTENDANCE_LABELS,
  EX_ATTENDANCE_STATUSES,
  ExSessionSchema,
  ExtracurricularSchema,
  type ExAttendanceStatus,
  type ExSessionDetail,
  type ExtracurricularView,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiSend } from "@/lib/api-client";

type Opt = { value: string; label: string };

export function ExtracurricularForm({ rooms, current }: { rooms: Opt[]; current?: ExtracurricularView }) {
  return (
    <InlineForm
      method={current ? "PUT" : "POST"}
      path={current ? `/extracurriculars/${current.id}` : "/extracurriculars"}
      schema={ExtracurricularSchema}
      submitLabel={current ? "Simpan perubahan" : "Buat ekstrakurikuler"}
      resetOnSuccess={!current}
      booleans={["requiresConsent"]}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="code" label="Kode" required defaultValue={current?.code} errors={e} placeholder="mis. PMR" />
          <TextField name="name" label="Nama" required defaultValue={current?.name} errors={e} />
          <TextField name="category" label="Kategori" required defaultValue={current?.category} errors={e} placeholder="mis. Olahraga, Seni, Sosial" />
          <TextField name="capacity" label="Kapasitas" type="number" inputMode="numeric" required defaultValue={current?.capacity ?? 30} errors={e} />
          <div className="self-end"><CheckboxField name="requiresConsent" label="Wajib persetujuan wali" defaultChecked={current?.requiresConsent ?? false} description="Pendaftar baru dapat diterima setelah wali menyetujui." /></div>
          <TextField name="scheduleText" label="Jadwal latihan" defaultValue={current?.scheduleText} errors={e} placeholder="mis. Jumat 14.00–16.00" />
          <SelectField name="roomId" label="Lokasi" placeholder="Belum ditentukan" defaultValue={current?.room?.id} options={rooms} errors={e} />
          <div className="sm:col-span-2 lg:col-span-3"><TextAreaField name="description" label="Uraian" defaultValue={current?.description} errors={e} /></div>
        </>
      )}
    />
  );
}

export function CoachForm({ id, employees }: { id: string; employees: Opt[] }) {
  return (
    <InlineForm
      path={`/extracurriculars/${id}/coaches`}
      schema={CoachSchema}
      submitLabel="Tambah pembina"
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => <SelectField name="employeeId" label="Pegawai" required placeholder="Pilih…" options={employees} errors={e} />}
    />
  );
}

/** Terima/tolak pendaftar. Penerimaan saat penuh otomatis masuk daftar tunggu. */
export function MemberDecision({ memberId, name }: { memberId: string; name: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decide = (accept: boolean) =>
    start(async () => {
      setError(null);
      setMsg(null);
      const res = await apiSend<{ status: string }>("POST", `/extracurricular-members/${memberId}/decision`, { accept, note: note.trim() || null });
      if (!res.ok) return setError(res.error.message);
      if (res.data.status === "WAITLISTED") setMsg("Kapasitas penuh: masuk daftar tunggu.");
      router.refresh();
    });
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (opsional)" className="h-8 w-44" aria-label={`Catatan keputusan ${name}`} />
        <Button type="button" size="xs" disabled={pending} onClick={() => decide(true)}>Terima</Button>
        <ConfirmButton label="Tolak" size="xs" disabled={pending} confirm={`Tolak pendaftaran ${name}?`} confirmLabel="Ya, tolak" onConfirm={() => decide(false)} />
      </span>
      {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

export function SessionForm({ id, today }: { id: string; today: string }) {
  const router = useRouter();
  return (
    <InlineForm<{ id: string }>
      path={`/extracurriculars/${id}/sessions`}
      schema={ExSessionSchema}
      submitLabel="Buat sesi latihan"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      onSuccess={(d) => router.push(`/extracurriculars/sessions/${d.id}`)}
      fields={(e) => (
        <>
          <TextField name="date" label="Tanggal" type="date" required defaultValue={today} errors={e} />
          <TextField name="startTime" label="Mulai" type="time" required defaultValue="14:00" errors={e} />
          <TextField name="endTime" label="Selesai" type="time" required defaultValue="16:00" errors={e} />
          <TextField name="topic" label="Materi" errors={e} />
        </>
      )}
    />
  );
}

/** Lembar kehadiran latihan: satu pilihan per peserta, simpan sekaligus. */
export function AttendanceSheet({ detail }: { detail: ExSessionDetail }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, ExAttendanceStatus>>(() => Object.fromEntries(detail.roster.map((r) => [r.studentId, r.status ?? "PRESENT"])));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      setMsg(null);
      const res = await apiSend("PUT", `/extracurricular-sessions/${detail.session.id}/attendance`, { entries: Object.entries(values).map(([studentId, status]) => ({ studentId, status })) });
      if (!res.ok) return setError(res.error.message);
      setMsg("Kehadiran tersimpan.");
      router.refresh();
    });
  if (!detail.roster.length) return <p className="text-sm text-muted-foreground">Belum ada peserta yang diterima.</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-3 py-2 font-medium">Peserta</th>
              <th className="px-3 py-2 font-medium">Kehadiran</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {detail.roster.map((r) => (
              <tr key={r.studentId}>
                <td className="px-3 py-2">{r.fullName}<span className="block text-xs text-muted-foreground">NIS {r.nis}{r.status === null ? " · belum dicatat" : ""}</span></td>
                <td className="px-3 py-2">
                  <fieldset className="flex flex-wrap gap-3">
                    <legend className="sr-only">Kehadiran {r.fullName}</legend>
                    {EX_ATTENDANCE_STATUSES.map((s) => (
                      <label key={s} className="flex items-center gap-1">
                        <input type="radio" name={`att-${r.studentId}`} checked={values[r.studentId] === s} onChange={() => setValues((v) => ({ ...v, [r.studentId]: s }))} className="accent-primary" />
                        {EX_ATTENDANCE_LABELS[s]}
                      </label>
                    ))}
                  </fieldset>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3">
        <Button type="button" size="sm" disabled={pending} onClick={save}>{pending ? "Menyimpan…" : "Simpan kehadiran"}</Button>
        {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
        {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
    </div>
  );
}
