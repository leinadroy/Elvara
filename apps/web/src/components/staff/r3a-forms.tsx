"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  GenerateShiftsSchema,
  LeaveRequestSchema,
  LeaveTypeSchema,
  StaffAttendanceCorrectionSchema,
  WEEKDAY_SHORT_LABELS,
  WorkScheduleSchema,
  type GenerateShiftsResult,
  type MyStaffAttendance,
  type StaffAttendanceDay,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { apiSend } from "@/lib/api-client";
import { AttendanceBadge } from "./r3a-bits";

type Opt = { value: string; label: string };

/** Kartu masuk/pulang hari ini (FR-18.1). Kunci idempoten baru per klik; kiriman ulang aman. */
export function CheckInCard({ today, shifts, nightShift = null }: { today: StaffAttendanceDay | null; shifts: { title: string; startTime: string; endTime: string }[]; nightShift?: MyStaffAttendance["nightShift"] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (kind: "CHECK_IN" | "CHECK_OUT") =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", "/me/staff-attendance", { kind, idempotencyKey: crypto.randomUUID() });
      if (!res.ok) return setError(res.error.message);
      router.refresh();
    });
  const checkedIn = !!today?.checkIn;
  const overnight = (s: { startTime: string; endTime: string }) => (s.endTime <= s.startTime ? " (selesai besok)" : "");
  return (
    <section aria-label="Kehadiran hari ini" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      {nightShift && !checkedIn && (
        <div className="flex flex-col gap-2 rounded-xl border border-primary/40 bg-accent p-3">
          <p className="text-sm"><span className="font-semibold">Jaga malam {nightShift.date}</span> · {nightShift.title} {nightShift.startTime}–{nightShift.endTime} · masuk {nightShift.checkIn}{nightShift.checkOut ? ` · pulang ${nightShift.checkOut}` : ""}. Jam pulang dicatat pada tanggal mulai tugas.</p>
          <Button type="button" className="self-start" variant={nightShift.checkOut ? "outline" : "default"} disabled={pending} onClick={() => send("CHECK_OUT")}>{pending ? "Mencatat…" : nightShift.checkOut ? "Perbarui jam pulang jaga malam" : "Catat pulang jaga malam"}</Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Hari ini</h2>
        {today && <AttendanceBadge status={today.status} />}
      </div>
      <p className="text-sm text-muted-foreground">
        {shifts.length ? `Tugas: ${shifts.map((s) => `${s.title} ${s.startTime}–${s.endTime}${overnight(s)}`).join(", ")}.` : "Tidak ada tugas terjadwal hari ini."}
        {today?.checkIn && ` Masuk ${today.checkIn}.`}
        {today?.checkOut && ` Pulang ${today.checkOut}.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {!checkedIn && <Button type="button" disabled={pending} onClick={() => send("CHECK_IN")}>{pending ? "Mencatat…" : "Catat masuk"}</Button>}
        {checkedIn && <Button type="button" variant={today?.checkOut ? "outline" : "default"} disabled={pending} onClick={() => send("CHECK_OUT")}>{pending ? "Mencatat…" : today?.checkOut ? "Perbarui jam pulang" : "Catat pulang"}</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}

/** Pengajuan koreksi kehadiran (FR-18.4). */
export function CorrectionForm({ today }: { today: string }) {
  return (
    <InlineForm
      path="/me/staff-attendance/corrections"
      schema={StaffAttendanceCorrectionSchema}
      submitLabel="Ajukan koreksi"
      className="grid gap-3 sm:grid-cols-3"
      transform={(v) => ({ ...v, checkIn: v.checkIn || null, checkOut: v.checkOut || null })}
      fields={(e) => (
        <>
          <TextField name="date" label="Tanggal" type="date" required defaultValue={today} errors={e} />
          <TextField name="checkIn" label="Jam masuk yang benar" type="time" errors={e} />
          <TextField name="checkOut" label="Jam pulang yang benar" type="time" errors={e} />
          <div className="sm:col-span-3"><TextAreaField name="reason" label="Alasan" required errors={e} description="Mis. lupa mencatat karena rapat pagi. Diputuskan admin kepegawaian." /></div>
        </>
      )}
    />
  );
}

/** Pengajuan cuti/izin (FR-19.2). */
export function LeaveRequestForm({ types, today }: { types: Opt[]; today: string }) {
  return (
    <InlineForm
      path="/me/leave-requests"
      schema={LeaveRequestSchema}
      submitLabel="Ajukan"
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="leaveTypeId" label="Jenis" required placeholder="Pilih…" options={types} errors={e} />
          <TextField name="startDate" label="Mulai" type="date" required defaultValue={today} errors={e} />
          <TextField name="endDate" label="Selesai" type="date" required defaultValue={today} errors={e} />
          <div className="sm:col-span-3"><TextAreaField name="reason" label="Alasan" required errors={e} description="Jumlah hari dihitung dari hari kerja Anda, di luar libur sekolah." /></div>
        </>
      )}
    />
  );
}

/** Keputusan dengan catatan opsional: setujui atau tolak (koreksi kehadiran / cuti). */
export function DecisionButtons({ path, subject }: { path: string; subject: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const decide = (approve: boolean) =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", path, { approve, note: note.trim() || null });
      if (!res.ok) return setError(res.error.message);
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Catatan (opsional)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="h-8 rounded-md border bg-background px-2 text-sm text-foreground" aria-label={`Catatan keputusan ${subject}`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <ConfirmButton label="Setujui" variant="default" disabled={pending} confirm={`Setujui ${subject}?`} confirmLabel="Ya, setujui" onConfirm={() => decide(true)} />
        <ConfirmButton label="Tolak" disabled={pending} confirm={`Tolak ${subject}?`} confirmLabel="Ya, tolak" onConfirm={() => decide(false)} />
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Pembatalan cuti dengan alasan (wajib untuk cuti yang sudah disetujui). */
export function CancelLeave({ id, needsReason }: { id: string; needsReason: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = () =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", `/leave-requests/${id}/cancel`, reason.trim() ? { reason: reason.trim() } : {});
      if (!res.ok) return setError(res.error.message);
      router.refresh();
    });
  if (!needsReason) return <span className="inline-flex flex-col gap-1"><ConfirmButton label="Batalkan" variant="ghost" disabled={pending} confirm="Batalkan pengajuan ini?" confirmLabel="Ya, batalkan" onConfirm={run} />{error && <span role="alert" className="text-xs text-destructive">{error}</span>}</span>;
  if (!open) return <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>Batalkan cuti</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(); }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Alasan pembatalan
        <input required minLength={5} value={reason} onChange={(e) => setReason(e.target.value)} className="h-8 w-64 rounded-md border bg-background px-2 text-sm text-foreground" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>Batalkan cuti</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Tutup</Button>
      {error && <p role="alert" className="w-full text-xs text-destructive">{error}</p>}
    </form>
  );
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** Pola kerja mingguan baru (FR-17.1). */
export function WorkScheduleForm({ employees, rooms, today }: { employees: Opt[]; rooms: Opt[]; today: string }) {
  return (
    <InlineForm
      path="/work-schedules"
      schema={WorkScheduleSchema}
      submitLabel="Simpan pola"
      booleans={WEEKDAYS.map((d) => `wd${d}`)}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      transform={(v) => {
        const weekdays = WEEKDAYS.filter((d) => v[`wd${d}`]);
        const rest = Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith("wd")));
        return { ...rest, weekdays, roomId: v.roomId || null };
      }}
      fields={(e) => (
        <>
          <SelectField name="employeeId" label="Pegawai" required placeholder="Pilih…" options={employees} errors={e} />
          <TextField name="title" label="Nama pola/tugas" required errors={e} placeholder="mis. Layanan tata usaha" />
          <TextField name="startTime" label="Mulai" type="time" required defaultValue="07:00" errors={e} />
          <TextField name="endTime" label="Selesai" type="time" required defaultValue="15:00" errors={e} description="Lebih awal dari jam mulai = selesai keesokan harinya (jaga malam)." />
          <SelectField name="roomId" label="Lokasi" placeholder="Belum ditentukan" options={rooms} errors={e} />
          <TextField name="validFrom" label="Berlaku mulai" type="date" required defaultValue={today} errors={e} />
          <fieldset className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <legend className="mb-1 text-sm font-medium">Hari kerja</legend>
            {WEEKDAYS.map((d) => <CheckboxField key={d} name={`wd${d}`} label={WEEKDAY_SHORT_LABELS[d]!} defaultChecked={d <= 5} />)}
            {e.weekdays && <p role="alert" className="w-full text-xs text-destructive">{e.weekdays.join(" ")}</p>}
          </fieldset>
        </>
      )}
    />
  );
}

/** Membuat tugas harian dari pola untuk rentang tanggal (FR-17.2). */
export function GenerateShiftsForm({ from, to }: { from: string; to: string }) {
  const [result, setResult] = useState<GenerateShiftsResult | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <InlineForm<GenerateShiftsResult>
        path="/work-schedules/generate"
        schema={GenerateShiftsSchema}
        submitLabel="Buat tugas dari pola"
        resetOnSuccess={false}
        onSuccess={setResult}
        className="grid gap-3 sm:grid-cols-2"
        fields={(e) => (
          <>
            <TextField name="from" label="Dari" type="date" required defaultValue={from} errors={e} />
            <TextField name="to" label="Sampai" type="date" required defaultValue={to} errors={e} />
          </>
        )}
      />
      {result && (
        <div role="status" className="text-sm">
          <p className="font-medium">{result.created} tugas dibuat.</p>
          {result.skipped.length > 0 && (
            <details>
              <summary className="cursor-pointer text-muted-foreground">{result.skipped.length} dilewati</summary>
              <ul className="mt-1 list-disc pl-5 text-muted-foreground">{result.skipped.slice(0, 50).map((s, i) => <li key={i}>{s.date} · {s.employee}: {s.reason}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/** Mengakhiri pola kerja pada tanggal tertentu. */
export function EndSchedule({ id, today }: { id: string; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>Akhiri pola</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        setError(null);
        const res = await apiSend("POST", `/work-schedules/${id}/end`, { validTo: date });
        if (!res.ok) return setError(res.error.message);
        router.refresh();
      });
    }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Berlaku sampai
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-sm text-foreground" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>Simpan</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Tutup</Button>
      {error && <p role="alert" className="w-full text-xs text-destructive">{error}</p>}
    </form>
  );
}

/** Jenis cuti/izin baru (FR-19.1). */
export function LeaveTypeForm() {
  return (
    <InlineForm
      path="/leave-types"
      schema={LeaveTypeSchema}
      submitLabel="Tambah jenis"
      booleans={["isActive", "requiresAttachment"]}
      className="grid gap-3 sm:grid-cols-4"
      transform={(v) => ({ ...v, annualQuotaDays: v.annualQuotaDays === "" || v.annualQuotaDays === undefined ? null : Number(v.annualQuotaDays) })}
      fields={(e) => (
        <>
          <TextField name="code" label="Kode" required errors={e} placeholder="mis. CUTI_MELAHIRKAN" />
          <TextField name="name" label="Nama" required errors={e} />
          <TextField name="annualQuotaDays" label="Kuota hari/tahun ajaran" type="number" errors={e} description="Kosongkan bila tanpa kuota." />
          <CheckboxField name="isActive" label="Aktif" defaultChecked />
          <CheckboxField name="requiresAttachment" label="Wajib lampiran bukti" description="Mis. sakit → surat dokter." />
        </>
      )}
    />
  );
}

/** FR-19.6: tetapkan guru pengganti atau tiadakan satu pertemuan pada hari cuti guru (perubahan jadwal R1). */
export function CoverLesson({ slotId, date, teachers, reason, label }: { slotId: string; date: string; teachers: Opt[]; reason: string; label: string }) {
  const router = useRouter();
  const [teacher, setTeacher] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (kind: "SUBSTITUTED" | "CANCELLED") =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", `/timetable/slots/${slotId}/exceptions`, { date, kind, substituteEmployeeId: kind === "SUBSTITUTED" ? teacher : null, reason });
      if (!res.ok) return setError(res.error.fieldErrors?.substituteEmployeeId?.[0] ?? res.error.message);
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <select value={teacher} onChange={(e) => setTeacher(e.target.value)} aria-label={`Guru pengganti ${label}`} className="h-8 max-w-[220px] rounded-md border bg-background px-2 text-sm">
          <option value="">Pilih guru pengganti…</option>
          {teachers.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <Button type="button" size="sm" disabled={pending || !teacher} onClick={() => send("SUBSTITUTED")}>Tetapkan</Button>
        <ConfirmButton label="Tiadakan" size="sm" disabled={pending} confirm={`Tiadakan pertemuan ${label}?`} confirmLabel="Ya, tiadakan" onConfirm={() => send("CANCELLED")} />
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
