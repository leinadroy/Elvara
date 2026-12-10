"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  COUNSELING_TOPICS,
  COUNSELING_TOPIC_LABELS,
  CounselingRequestSchema,
  HEALTH_COMPLAINTS,
  HEALTH_COMPLAINT_LABELS,
  HEALTH_NOTIFY_OUTCOMES,
  HEALTH_OUTCOMES,
  HEALTH_OUTCOME_LABELS,
  HealthVisitSchema,
  type CounselingOptions,
  type CounselingRequestView,
  type HealthOutcome,
  type HealthStudentOption,
  type HealthVisitView,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { FormErrorSummary, useApiForm } from "@/components/form";
import { Button } from "@/components/ui/button";
import { apiGetClient, apiSend } from "@/lib/api-client";
import { areaCls, ErrorText, Field, inputCls, useSend } from "./safety-forms";

function useStudentSearch(path: string, enabled = true) {
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<HealthStudentOption[]>([]);
  useEffect(() => {
    if (!enabled || q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const r = await apiGetClient<HealthStudentOption[] | CounselingOptions>(`${path}?q=${encodeURIComponent(q.trim())}`);
      if (r.ok) setOpts(Array.isArray(r.data) ? r.data : r.data.students);
    }, 250);
    return () => clearTimeout(t);
  }, [q, path, enabled]);
  return { q, setQ, opts };
}

// ───────────── UKS (FR-39.1–39.2) ─────────────

export function NewVisitForm() {
  const router = useRouter();
  const form = useApiForm();
  const { q, setQ, opts } = useStudentSearch("/health/student-options");
  const [student, setStudent] = useState<HealthStudentOption | null>(null);
  const [complaint, setComplaint] = useState("");
  const [arrivedTime, setTime] = useState("");
  const [complaintNote, setCNote] = useState("");
  const [actionNote, setANote] = useState("");
  const e = form.fieldErrors;
  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const r = await form.run<{ id: string }>({ schema: HealthVisitSchema, values: { studentId: student?.id ?? "", complaint: complaint || undefined, arrivedTime: arrivedTime || null, complaintNote: complaintNote || null, actionNote: actionNote || null }, send: (v) => apiSend("POST", "/health/visits", v) });
        if (!r) return;
        setStudent(null); setComplaint(""); setTime(""); setCNote(""); setANote(""); setQ("");
        router.refresh();
      }}
    >
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      {student ? (
        <p className="flex items-center gap-2 rounded-lg border bg-muted px-3 py-2 text-base">
          <strong>{student.name}</strong>
          <span className="text-sm text-muted-foreground">{[student.classCode, student.nis].filter(Boolean).join(" · ")}</span>
          <button type="button" className="ml-auto text-sm underline" onClick={() => setStudent(null)}>Ganti</button>
        </p>
      ) : (
        <Field label="Siswa" required error={e.studentId?.[0]}>
          <input value={q} onChange={(x) => setQ(x.target.value)} className={inputCls} placeholder="Ketik nama atau NIS" />
          {q.trim().length >= 2 && (
            <ul className="flex max-h-56 flex-col overflow-auto rounded-lg border">
              {opts.length ? opts.map((o) => (
                <li key={o.id}><button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => setStudent(o)}>{o.name} <span className="text-muted-foreground">{[o.classCode, o.nis].filter(Boolean).join(" · ")}</span></button></li>
              )) : <li className="px-3 py-2 text-sm text-muted-foreground">Tidak ada siswa yang cocok.</li>}
            </ul>
          )}
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Keluhan" required error={e.complaint?.[0]}>
          <select value={complaint} onChange={(x) => setComplaint(x.target.value)} className={inputCls}>
            <option value="">Pilih</option>
            {HEALTH_COMPLAINTS.map((c) => <option key={c} value={c}>{HEALTH_COMPLAINT_LABELS[c]}</option>)}
          </select>
        </Field>
        <Field label="Jam datang" hint="Kosongkan bila baru datang." error={e.arrivedTime?.[0]}><input type="time" value={arrivedTime} onChange={(x) => setTime(x.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="Catatan keluhan" hint="Hanya terbaca petugas ruang kesehatan."><textarea value={complaintNote} onChange={(x) => setCNote(x.target.value)} className={areaCls} rows={2} maxLength={1000} /></Field>
      <Field label="Tindakan"><textarea value={actionNote} onChange={(x) => setANote(x.target.value)} className={areaCls} rows={2} maxLength={1000} /></Field>
      <Button type="submit" disabled={form.pending} className="self-start">{form.pending ? "Menyimpan…" : "Catat kunjungan"}</Button>
    </form>
  );
}

export function CloseVisitForm({ v }: { v: HealthVisitView }) {
  const { pending, error, send } = useSend();
  const [outcome, setOutcome] = useState<HealthOutcome | "">("");
  const [referralTarget, setTarget] = useState("");
  const [notifyGuardian, setNotify] = useState(false);
  const auto = outcome !== "" && HEALTH_NOTIFY_OUTCOMES.includes(outcome);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/health/visits/${v.id}/close`, { version: v.version, outcome, referralTarget: referralTarget || null, notifyGuardian });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Hasil">
          <select value={outcome} onChange={(x) => setOutcome(x.target.value as HealthOutcome)} className={inputCls}>
            <option value="">Pilih hasil</option>
            {HEALTH_OUTCOMES.map((o) => <option key={o} value={o}>{HEALTH_OUTCOME_LABELS[o]}</option>)}
          </select>
        </Field>
        {outcome === "REFERRED" && <Field label="Dirujuk ke"><input value={referralTarget} onChange={(x) => setTarget(x.target.value)} className={inputCls} placeholder="mis. Puskesmas Cempaka" maxLength={160} /></Field>}
      </div>
      {outcome && (auto ? (
        <p className="text-sm text-muted-foreground">Wali diberi tahu otomatis ({v.guardianAccounts} akun) tanpa keluhan atau tindakan.{v.guardianAccounts === 0 ? " Siswa ini belum punya wali dengan akun: hubungi wali lewat telepon." : ""}</p>
      ) : (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notifyGuardian} onChange={(x) => setNotify(x.target.checked)} className="size-5 accent-primary" />Beri tahu wali juga ({v.guardianAccounts} akun)</label>
      ))}
      <ErrorText error={error} />
      <Button type="submit" size="sm" disabled={pending || !outcome || (outcome === "REFERRED" && !referralTarget.trim())} className="self-start">Selesaikan kunjungan</Button>
    </form>
  );
}

export function VisitNotesForm({ v }: { v: HealthVisitView }) {
  const { pending, error, send } = useSend();
  const [complaintNote, setC] = useState(v.complaintNote ?? "");
  const [actionNote, setA] = useState(v.actionNote ?? "");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("PUT", `/health/visits/${v.id}`, { version: v.version, complaintNote: complaintNote || null, actionNote: actionNote || null });
      }}
    >
      <Field label="Catatan keluhan"><textarea value={complaintNote} onChange={(x) => setC(x.target.value)} className={areaCls} rows={2} maxLength={1000} /></Field>
      <Field label="Tindakan"><textarea value={actionNote} onChange={(x) => setA(x.target.value)} className={areaCls} rows={2} maxLength={1000} /></Field>
      <ErrorText error={error} />
      <Button type="submit" size="sm" variant="outline" disabled={pending} className="self-start">Simpan catatan</Button>
    </form>
  );
}

// ───────────── Konseling (FR-40.1–40.5) ─────────────

export function CounselingRequestForm({ options, pickStudent }: { options: CounselingOptions; pickStudent: "self" | "child" | "search" }) {
  const router = useRouter();
  const form = useApiForm();
  const search = useStudentSearch("/counseling/options", pickStudent === "search");
  const [studentId, setStudent] = useState(options.students.length === 1 && options.students[0] ? options.students[0].id : "");
  const [topic, setTopic] = useState("");
  const [note, setNote] = useState("");
  const [preferredText, setPref] = useState("");
  const choices = pickStudent === "search" ? search.opts : options.students;
  const e = form.fieldErrors;
  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const r = await form.run({ schema: CounselingRequestSchema, values: { studentId: studentId || null, topic: topic || undefined, note: note || null, preferredText: preferredText || null }, send: (v) => apiSend("POST", "/counseling/requests", v) });
        if (!r) return;
        setTopic(""); setNote(""); setPref("");
        router.refresh();
      }}
    >
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      {pickStudent !== "self" && (
        <Field label={pickStudent === "child" ? "Anak" : "Siswa"} required error={e.studentId?.[0]}>
          {pickStudent === "search" && <input value={search.q} onChange={(x) => search.setQ(x.target.value)} className={inputCls} placeholder="Cari nama atau NIS" />}
          <select value={studentId} onChange={(x) => setStudent(x.target.value)} className={inputCls}>
            <option value="">Pilih siswa</option>
            {choices.map((s) => <option key={s.id} value={s.id}>{s.name}{s.classCode ? ` (${s.classCode})` : ""}</option>)}
          </select>
        </Field>
      )}
      <Field label="Topik" required error={e.topic?.[0]}>
        <select value={topic} onChange={(x) => setTopic(x.target.value)} className={inputCls}>
          <option value="">Pilih topik</option>
          {COUNSELING_TOPICS.map((t) => <option key={t} value={t}>{COUNSELING_TOPIC_LABELS[t]}</option>)}
        </select>
      </Field>
      <Field label="Catatan untuk konselor (opsional)" hint="Hanya terbaca konselor."><textarea value={note} onChange={(x) => setNote(x.target.value)} className={areaCls} rows={3} maxLength={1000} /></Field>
      <Field label="Waktu yang cocok (opsional)" hint="Mis. 'Selasa setelah jam ke-6'."><input value={preferredText} onChange={(x) => setPref(x.target.value)} className={inputCls} maxLength={160} /></Field>
      <Button type="submit" disabled={form.pending} className="self-start">{form.pending ? "Mengirim…" : "Minta konseling"}</Button>
    </form>
  );
}

export function CancelCounselingButton({ id }: { id: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col">
      <ConfirmButton label="Batalkan permintaan" size="xs" confirm="Batalkan permintaan konseling ini?" disabled={pending} onConfirm={() => send("POST", `/counseling/requests/${id}/cancel`, undefined)} />
      <ErrorText error={error} />
    </span>
  );
}

export function ScheduleForm({ r, rooms }: { r: CounselingRequestView; rooms: { id: string; label: string }[] }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [startTime, setStart] = useState("");
  const [endTime, setEnd] = useState("");
  const [roomId, setRoom] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  if (!open && !declining)
    return (
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setOpen(true)}>{r.status === "SCHEDULED" ? "Jadwal ulang" : "Jadwalkan"}</Button>
        {r.status === "REQUESTED" && <Button size="sm" variant="ghost" onClick={() => setDeclining(true)}>Tolak</Button>}
      </div>
    );
  if (declining)
    return (
      <form className="flex flex-col gap-2 rounded-lg border p-3" onSubmit={(ev) => { ev.preventDefault(); send("POST", `/counseling/requests/${r.id}/decline`, { version: r.version, reason }); }}>
        <Field label="Alasan menolak" hint="Dibaca pengaju."><input value={reason} onChange={(x) => setReason(x.target.value)} className={inputCls} maxLength={300} /></Field>
        <ErrorText error={error} />
        <div className="flex gap-2"><Button type="submit" size="sm" disabled={pending || reason.trim().length < 5}>Tolak</Button><Button type="button" size="sm" variant="ghost" onClick={() => setDeclining(false)}>Batal</Button></div>
      </form>
    );
  return (
    <form className="flex flex-col gap-2 rounded-lg border p-3" onSubmit={(ev) => { ev.preventDefault(); send("POST", `/counseling/requests/${r.id}/schedule`, { version: r.version, date, startTime, endTime, roomId: roomId || null }, () => setOpen(false)); }}>
      <div className="grid gap-2 sm:grid-cols-4">
        <Field label="Tanggal"><input type="date" value={date} onChange={(x) => setDate(x.target.value)} className={inputCls} /></Field>
        <Field label="Mulai"><input type="time" value={startTime} onChange={(x) => setStart(x.target.value)} className={inputCls} /></Field>
        <Field label="Selesai"><input type="time" value={endTime} onChange={(x) => setEnd(x.target.value)} className={inputCls} /></Field>
        <Field label="Ruang (opsional)">
          <select value={roomId} onChange={(x) => setRoom(x.target.value)} className={inputCls}>
            <option value="">Tanpa ruang</option>
            {rooms.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </Field>
      </div>
      <ErrorText error={error} />
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={pending || !date || !startTime || !endTime}>Simpan jadwal</Button><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Batal</Button></div>
    </form>
  );
}

export function AppointmentActions({ id }: { id: string }) {
  const { pending, error, send } = useSend();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const path = `/counseling/appointments/${id}/actions`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending} onClick={() => send("POST", path, { action: "DONE" })}>Tandai selesai</Button>
        <ConfirmButton label="Tidak hadir" size="sm" confirm="Catat siswa tidak hadir? Permintaan kembali ke antrean untuk dijadwal ulang." disabled={pending} onConfirm={() => send("POST", path, { action: "NO_SHOW" })} />
        <Button size="sm" variant="ghost" onClick={() => setCancelling(!cancelling)}>Batalkan janji</Button>
      </div>
      {cancelling && (
        <form className="flex flex-col gap-2" onSubmit={(ev) => { ev.preventDefault(); send("POST", path, { action: "CANCEL", reason }); }}>
          <Field label="Alasan pembatalan"><input value={reason} onChange={(x) => setReason(x.target.value)} className={inputCls} maxLength={300} /></Field>
          <Button type="submit" size="sm" variant="outline" disabled={pending || reason.trim().length < 5} className="self-start">Batalkan</Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function CounselingNoteForm({ id, latest }: { id: string; latest: string }) {
  const { pending, error, send } = useSend();
  const [content, setContent] = useState(latest);
  return (
    <form className="flex flex-col gap-2" onSubmit={(ev) => { ev.preventDefault(); send("POST", `/counseling/appointments/${id}/notes`, { content }); }}>
      <Field label="Catatan sesi" hint="Setiap simpan membuat versi baru. Hanya Anda yang dapat membaca catatan ini.">
        <textarea value={content} onChange={(x) => setContent(x.target.value)} className={areaCls} rows={8} maxLength={8000} />
      </Field>
      <ErrorText error={error} />
      <Button type="submit" size="sm" disabled={pending || content.trim().length < 2 || content === latest} className="self-start">Simpan versi baru</Button>
    </form>
  );
}
