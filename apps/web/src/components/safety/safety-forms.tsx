"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import {
  CreateEmergencySchema,
  CreateSafetyReportSchema,
  EMERGENCY_KINDS,
  EMERGENCY_KIND_LABELS,
  SAFETY_CATEGORIES,
  SAFETY_CATEGORY_LABELS,
  SAFETY_CONTACT_LABELS,
  SAFETY_CONTACT_MODES,
  SAFETY_IDENTITY_LABELS,
  SAFETY_IDENTITY_MODES,
  SAFETY_URGENCIES,
  SAFETY_URGENCY_LABELS,
  SafetySettingSchema,
  SafetyTriageSchema,
  type EmergencyView,
  type SafetyEmployeeOption,
  type SafetyHelp,
  type SafetyReportForTriage,
  type SafetySettingView,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { FormErrorSummary, useApiForm } from "@/components/form";
import { Button } from "@/components/ui/button";
import { apiGetClient, apiSend } from "@/lib/api-client";

export const inputCls = "h-11 w-full rounded-lg border bg-background px-3 text-base text-foreground";
export const areaCls = "min-h-24 w-full rounded-lg border bg-background px-3 py-2 text-base text-foreground";

export function Field({ label, required, error, hint, children, className = "" }: { label: string; required?: boolean; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-sm ${className}`}>
      <span className="font-medium">{label}{required && <span className="text-destructive"> *</span>}</span>
      {children}
      {hint && !error && <span className="text-xs text-muted-foreground">{hint}</span>}
      {error && <span className="text-xs text-destructive">{error}</span>}
    </label>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

/** Kirim satu aksi, muat ulang data server, tampilkan galat (termasuk 409 versi). */
export function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (method: "POST" | "PUT" | "DELETE", path: string, body: unknown, after?: (data: unknown) => void) =>
    start(async () => {
      setError(null);
      const res = await apiSend(method, path, body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe ? `${res.error.message} ${fe}` : res.error.message);
      }
      after?.(res.data);
      router.refresh();
    });
  return { pending, error, send, setError };
}

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// ───────────── Pengaturan (FR-38.1) ─────────────

export function SafetySettingsForm({ initial }: { initial: SafetySettingView }) {
  const router = useRouter();
  const form = useApiForm();
  const [sosEnabled, setSos] = useState(initial.sosEnabled);
  const [helpContacts, setContacts] = useState(initial.helpContacts ?? "");
  const [saved, setSaved] = useState(false);
  return (
    <form
      noValidate
      className="flex max-w-xl flex-col gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        setSaved(false);
        const r = await form.run({ schema: SafetySettingSchema, values: { sosEnabled, helpContacts: helpContacts || null }, send: (v) => apiSend("PUT", "/safety/settings", v) });
        if (r) {
          setSaved(true);
          router.refresh();
        }
      }}
    >
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <Field label="Nomor bantuan sekolah" required={sosEnabled} error={form.fieldErrors.helpContacts?.[0]} hint="Tampil di halaman Bantuan, bukti laporan mendesak, dan saat SOS belum diakui. Satu baris per nomor, mis. 'Ruang bimbingan konseling: 0812-…'.">
        <textarea value={helpContacts} onChange={(e) => setContacts(e.target.value)} className={areaCls} rows={4} maxLength={600} />
      </Field>
      <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
        <input type="checkbox" checked={sosEnabled} onChange={(e) => setSos(e.target.checked)} className="mt-0.5 size-5 accent-primary" />
        <span>
          <span className="font-medium">Aktifkan SOS</span>
          <span className="block text-muted-foreground">Siswa dan pegawai dapat mengirim SOS. Nyalakan hanya setelah sekolah menetapkan petugas siaga: konselor, petugas keamanan yang bertugas, dan kepala sekolah menerima setiap SOS.</span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={form.pending}>{form.pending ? "Menyimpan…" : "Simpan pengaturan"}</Button>
        {saved && <span role="status" className="text-sm text-muted-foreground">Tersimpan.</span>}
      </div>
    </form>
  );
}

// ───────────── Buat laporan (FR-36.2) ─────────────

export function NewReportForm({ help, isEmployee, isStudent = false }: { help: SafetyHelp; isEmployee: boolean; isStudent?: boolean }) {
  /** Siswa disapa "kamu"; pegawai dan wali tetap "Anda". */
  const you = isStudent ? "kamu" : "Anda";
  const router = useRouter();
  const form = useApiForm();
  const [key] = useState(newKey);
  const [category, setCategory] = useState("");
  const [narrative, setNarrative] = useState("");
  const [whenText, setWhen] = useState("");
  const [placeText, setPlace] = useState("");
  const [danger, setDanger] = useState<"" | "yes" | "no">("");
  const [identityMode, setIdentity] = useState("");
  const [contactMode, setContact] = useState<string>("APP_ONLY");
  const [studentId, setStudent] = useState("");
  const [mentions, setMentions] = useState<SafetyEmployeeOption[]>([]);
  const [students, setStudents] = useState<{ id: string; name: string; classCode: string | null }[]>([]);
  const [q, setQ] = useState("");
  const [sq, setSq] = useState("");
  const [empOptions, setEmpOptions] = useState<SafetyEmployeeOption[]>([]);
  const e = form.fieldErrors;

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const r = await apiGetClient<SafetyEmployeeOption[]>(`/safety/employee-options?q=${encodeURIComponent(q.trim())}`);
      if (r.ok) setEmpOptions(r.data);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!isEmployee || sq.trim().length < 2) return;
    const t = setTimeout(async () => {
      const r = await apiGetClient<{ id: string; name: string; classCode: string | null }[]>(`/safety/student-options?q=${encodeURIComponent(sq.trim())}`);
      if (r.ok) setStudents(r.data);
    }, 250);
    return () => clearTimeout(t);
  }, [sq, isEmployee]);

  const studentChoices = isEmployee ? students : help.students;
  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const values = {
          category: category || undefined, narrative, whenText: whenText || null, placeText: placeText || null, dangerNow: danger === "yes", identityMode: identityMode || undefined, contactMode,
          studentId: studentId || null, mentionEmployeeIds: mentions.map((m) => m.id), idempotencyKey: key,
        };
        if (!danger) {
          form.setError({ code: "VALIDATION_FAILED", message: "Jawab pertanyaan apakah ada yang dalam bahaya sekarang.", requestId: "-" });
          return;
        }
        const r = await form.run<{ id: string }>({ schema: CreateSafetyReportSchema, values, send: (v) => apiSend("POST", "/safety/reports", v) });
        if (r) router.push(`/safety/reports/${r.id}?baru=1`);
      }}
    >
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-1 font-medium">Apakah ada yang dalam bahaya sekarang? <span className="text-destructive">*</span></legend>
        <div className="grid grid-cols-2 gap-2">
          {(["yes", "no"] as const).map((v) => (
            <label key={v} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-3 text-base font-medium ${danger === v ? "border-primary bg-accent" : ""}`}>
              <input type="radio" name="danger" checked={danger === v} onChange={() => setDanger(v)} className="size-5 accent-primary" />
              {v === "yes" ? "Ya, sekarang" : "Tidak sekarang"}
            </label>
          ))}
        </div>
        {danger === "yes" && (
          <p role="alert" className="rounded-lg border-2 border-destructive/40 bg-destructive/5 p-3 text-base">
            <strong>Cari orang dewasa terdekat atau hubungi nomor bantuan sekarang.</strong>
            {help.helpContacts ? <span className="mt-1 block whitespace-pre-line">{help.helpContacts}</span> : null}
            <span className="mt-1 block text-sm">Laporan ini tetap dikirim; target konselor membacanya 15 menit.</span>
          </p>
        )}
      </fieldset>
      <Field label="Apa yang terjadi?" required error={e.category?.[0]}>
        <select value={category} onChange={(x) => setCategory(x.target.value)} className={inputCls}>
          <option value="">Pilih jenis kejadian</option>
          {SAFETY_CATEGORIES.map((c) => <option key={c} value={c}>{SAFETY_CATEGORY_LABELS[c]}</option>)}
        </select>
      </Field>
      <Field label="Ceritakan dengan kata-kata sendiri" required error={e.narrative?.[0]} hint={`Tidak perlu bukti lengkap. Tulis yang ${you} tahu: siapa, apa, sudah berapa lama.`}>
        <textarea value={narrative} onChange={(x) => setNarrative(x.target.value)} className={areaCls} rows={6} maxLength={4000} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kapan (opsional)" hint="Mis. 'tadi istirahat', 'sejak minggu lalu'."><input value={whenText} onChange={(x) => setWhen(x.target.value)} className={inputCls} maxLength={120} /></Field>
        <Field label="Di mana (opsional)"><input value={placeText} onChange={(x) => setPlace(x.target.value)} className={inputCls} maxLength={160} /></Field>
      </div>
      {(studentChoices.length > 0 || isEmployee) && (
        <Field label={isEmployee ? "Siswa yang perlu dibantu (opsional)" : help.students.length > 1 ? "Untuk anak" : "Laporan ini tentang"} error={e.studentId?.[0]}>
          {isEmployee && <input value={sq} onChange={(x) => setSq(x.target.value)} placeholder="Cari nama atau NIS siswa" className={inputCls} />}
          <select value={studentId} onChange={(x) => setStudent(x.target.value)} className={inputCls}>
            <option value="">{isEmployee ? "Tidak memilih siswa" : "Bukan tentang siswa tertentu"}</option>
            {studentChoices.map((s) => <option key={s.id} value={s.id}>{s.name}{s.classCode ? ` (${s.classCode})` : ""}</option>)}
          </select>
        </Field>
      )}
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-1 font-medium">Siapa yang boleh tahu nama {you}? <span className="text-destructive">*</span></legend>
        {SAFETY_IDENTITY_MODES.map((m) => (
          <label key={m} className={`flex min-h-12 cursor-pointer items-start gap-2 rounded-lg border p-3 ${identityMode === m ? "border-primary bg-accent" : ""}`}>
            <input type="radio" name="identity" checked={identityMode === m} onChange={() => setIdentity(m)} className="mt-0.5 size-5 accent-primary" />
            <span>{SAFETY_IDENTITY_LABELS[m]}</span>
          </label>
        ))}
        {e.identityMode && <span className="text-xs text-destructive">{e.identityMode[0]}</span>}
        <span className="text-xs text-muted-foreground">Laporan selalu tercatat atas akun {you} agar konselor dapat membalas. Bila ada bahaya serius, petugas mungkin perlu melibatkan pihak lain sesuai aturan sekolah.</span>
      </fieldset>
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-1 font-medium">Cara aman menghubungi {you}</legend>
        {SAFETY_CONTACT_MODES.map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name="contact" checked={contactMode === m} onChange={() => setContact(m)} className="size-5 accent-primary" />
            {SAFETY_CONTACT_LABELS[m]}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-2 text-sm">
        <span className="font-medium">Ada pegawai sekolah yang terlibat? (opsional)</span>
        <span className="text-xs text-muted-foreground">Pegawai yang {you} pilih tidak akan menerima atau membaca laporan ini.</span>
        {mentions.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {mentions.map((m) => (
              <li key={m.id} className="flex items-center gap-1 rounded-full border bg-muted px-2 py-0.5 text-xs">
                {m.name}
                <button type="button" aria-label={`Hapus ${m.name}`} onClick={() => setMentions(mentions.filter((x) => x.id !== m.id))} className="px-1 text-muted-foreground hover:text-foreground">×</button>
              </li>
            ))}
          </ul>
        )}
        {mentions.length < 5 && (
          <>
            <input value={q} onChange={(x) => setQ(x.target.value)} placeholder="Ketik minimal 2 huruf nama pegawai" className={inputCls} />
            {q.trim().length >= 2 && empOptions.length > 0 && (
              <ul className="flex max-h-48 flex-col overflow-auto rounded-lg border">
                {empOptions.filter((o) => !mentions.some((m) => m.id === o.id)).map((o) => (
                  <li key={o.id}>
                    <button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => { setMentions([...mentions, o]); setQ(""); setEmpOptions([]); }}>
                      {o.name}{o.position ? <span className="text-muted-foreground"> · {o.position}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <Button type="submit" size="lg" disabled={form.pending} className="h-12 self-start px-6 text-base">{form.pending ? "Mengirim…" : "Kirim laporan"}</Button>
      <p className="text-xs text-muted-foreground">Lampiran (foto atau PDF) dapat ditambahkan setelah laporan terkirim.</p>
    </form>
  );
}

export function ReplyForm({ reportId, needInfo }: { reportId: string; needInfo: boolean }) {
  const { pending, error, send } = useSend();
  const [body, setBody] = useState("");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/reports/mine/${reportId}/replies`, { body }, () => setBody(""));
      }}
    >
      <Field label={needInfo ? "Jawab permintaan informasi" : "Tambah informasi"}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} className={areaCls} rows={3} maxLength={2000} />
      </Field>
      <ErrorText error={error} />
      <Button type="submit" disabled={pending || body.trim().length < 2} className="self-start">{pending ? "Mengirim…" : "Kirim"}</Button>
    </form>
  );
}

// ───────────── Triase (FR-37.2) ─────────────

export function TriageForm({ r }: { r: SafetyReportForTriage }) {
  const router = useRouter();
  const form = useApiForm();
  const [urgency, setUrgency] = useState(r.dangerNow ? "HIGH" : "");
  const [decision, setDecision] = useState<"OPEN_CASE" | "OUT_OF_SCOPE">("OPEN_CASE");
  const [ownerUserId, setOwner] = useState("");
  const [triageNote, setNote] = useState("");
  const [outOfScopeReason, setReason] = useState("");
  const e = form.fieldErrors;
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const res = await form.run<{ caseId: string | null }>({
          schema: SafetyTriageSchema,
          values: { version: r.version, urgency: urgency || undefined, decision, ownerUserId: decision === "OPEN_CASE" ? ownerUserId || null : null, triageNote: triageNote || null, outOfScopeReason: decision === "OUT_OF_SCOPE" ? outOfScopeReason || null : null },
          send: (v) => apiSend("POST", `/safety/triage/${r.id}`, v),
        });
        if (!res) return;
        router.push(res.caseId ? `/safety/cases/${res.caseId}` : "/safety/triage");
        router.refresh();
      }}
    >
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="mb-1 font-medium">Urgensi <span className="text-destructive">*</span></legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SAFETY_URGENCIES.map((u) => (
            <label key={u} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 ${urgency === u ? "border-primary bg-accent" : ""}`}>
              <input type="radio" name="urgency" checked={urgency === u} onChange={() => setUrgency(u)} className="size-5 accent-primary" />
              {SAFETY_URGENCY_LABELS[u]}
            </label>
          ))}
        </div>
        {e.urgency && <span className="text-xs text-destructive">{e.urgency[0]}</span>}
      </fieldset>
      <Field label="Catatan pemilahan (opsional)" hint="Terlihat oleh tim kasus."><textarea value={triageNote} onChange={(x) => setNote(x.target.value)} className={areaCls} rows={3} maxLength={1000} /></Field>
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-1 font-medium">Keputusan</legend>
        <label className="flex items-center gap-2"><input type="radio" checked={decision === "OPEN_CASE"} onChange={() => setDecision("OPEN_CASE")} className="size-5 accent-primary" />Buka kasus</label>
        <label className="flex items-center gap-2"><input type="radio" checked={decision === "OUT_OF_SCOPE"} onChange={() => setDecision("OUT_OF_SCOPE")} className="size-5 accent-primary" />Di luar lingkup keselamatan siswa</label>
      </fieldset>
      {decision === "OPEN_CASE" ? (
        <Field label="Penanggung jawab" required error={e.ownerUserId?.[0]} hint="Konselor yang disebut dalam laporan tidak muncul di daftar.">
          <select value={ownerUserId} onChange={(x) => setOwner(x.target.value)} className={inputCls}>
            <option value="">Pilih penanggung jawab</option>
            {r.ownerOptions.map((o) => <option key={o.userId} value={o.userId}>{o.name}</option>)}
          </select>
        </Field>
      ) : (
        <Field label="Alasan dan saran tujuan rujukan" required error={e.outOfScopeReason?.[0]} hint="Dibaca pelapor. Mis. 'Ini masalah nilai; silakan hubungi wali kelas.'">
          <textarea value={outOfScopeReason} onChange={(x) => setReason(x.target.value)} className={areaCls} rows={3} maxLength={500} />
        </Field>
      )}
      <Button type="submit" disabled={form.pending} className="self-start">{form.pending ? "Menyimpan…" : decision === "OPEN_CASE" ? "Buka kasus" : "Simpan keputusan"}</Button>
    </form>
  );
}

// ───────────── SOS (FR-38.2–38.5) ─────────────

export function SosForm({ help, drill = false }: { help: SafetyHelp; drill?: boolean }) {
  const router = useRouter();
  const form = useApiForm();
  const [key] = useState(newKey);
  const [kind, setKind] = useState("");
  const [buildingId, setBuilding] = useState("");
  const [placeText, setPlace] = useState("");
  const [note, setNote] = useState("");
  const e = form.fieldErrors;
  const submit = async () => {
    const r = await form.run<{ id: string }>({ schema: CreateEmergencySchema, values: { kind: kind || undefined, buildingId: buildingId || null, placeText: placeText || null, note: note || null, drill, idempotencyKey: key }, send: (v) => apiSend("POST", "/safety/emergencies", v) });
    if (r) router.push(`/safety/emergencies/${r.id}`);
  };
  return (
    <div className="flex flex-col gap-4">
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-1 font-medium">Bantuan apa? <span className="text-destructive">*</span></legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {EMERGENCY_KINDS.map((k) => (
            <label key={k} className={`flex min-h-14 cursor-pointer items-center gap-2 rounded-lg border px-3 text-base font-medium ${kind === k ? "border-destructive bg-destructive/10" : ""}`}>
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="size-5 accent-destructive" />
              {EMERGENCY_KIND_LABELS[k]}
            </label>
          ))}
        </div>
        {e.kind && <span className="text-xs text-destructive">{e.kind[0]}</span>}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Gedung" error={e.buildingId?.[0]}>
          <select value={buildingId} onChange={(x) => setBuilding(x.target.value)} className={inputCls}>
            <option value="">Pilih gedung</option>
            {help.buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <Field label="Tempat" error={e.placeText?.[0]} hint="Mis. 'toilet lantai 2', 'lapangan belakang'."><input value={placeText} onChange={(x) => setPlace(x.target.value)} className={inputCls} maxLength={120} /></Field>
      </div>
      <Field label="Catatan singkat (opsional)"><input value={note} onChange={(x) => setNote(x.target.value)} className={inputCls} maxLength={300} /></Field>
      <ConfirmButton
        label={form.pending ? "Mengirim…" : drill ? "Kirim SOS latihan" : "Kirim SOS"}
        confirm={drill ? "Kirim SOS LATIHAN ke konselor, petugas keamanan yang bertugas, dan kepala sekolah?" : "Kirim SOS sekarang? Konselor, petugas keamanan yang bertugas, dan kepala sekolah akan langsung diberi tahu."}
        confirmLabel={drill ? "Ya, kirim latihan" : "Ya, kirim SOS"}
        variant="destructive"
        size="lg"
        disabled={form.pending}
        onConfirm={submit}
      />
    </div>
  );
}

/** Muat ulang data server berkala (SOS aktif). */
export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

export function SosActions({ e }: { e: EmergencyView }) {
  const { pending, error, send } = useSend();
  const [outcome, setOutcome] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {e.status === "SENT" && <Button type="button" size="lg" variant="destructive" disabled={pending} onClick={() => send("POST", `/safety/emergencies/${e.id}/actions`, { version: e.version, action: "ACK" })}>Akui SOS</Button>}
        {e.status !== "RESPONDING" && <Button type="button" size="lg" variant="outline" disabled={pending} onClick={() => send("POST", `/safety/emergencies/${e.id}/actions`, { version: e.version, action: "RESPOND" })}>Saya menuju lokasi</Button>}
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(ev) => {
          ev.preventDefault();
          send("POST", `/safety/emergencies/${e.id}/actions`, { version: e.version, action: "RESOLVE", outcome });
        }}
      >
        <Field label="Hasil penanganan" hint="Wajib untuk menutup SOS."><input value={outcome} onChange={(x) => setOutcome(x.target.value)} className={inputCls} maxLength={500} /></Field>
        <Button type="submit" variant="outline" disabled={pending || outcome.trim().length < 5} className="self-start">Tutup SOS</Button>
      </form>
      <ErrorText error={error} />
    </div>
  );
}

export function SosCancelButton({ id }: { id: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="flex flex-col gap-1">
      <ConfirmButton label="Minta batal" confirm="Minta SOS dibatalkan? Petugas tetap memastikan Anda aman sebelum menutupnya." disabled={pending} onConfirm={() => send("POST", `/safety/emergencies/${id}/cancel`, undefined)} />
      <ErrorText error={error} />
    </span>
  );
}
