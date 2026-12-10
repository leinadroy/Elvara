"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import {
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_LEVEL_LABELS,
  INCIDENT_LEVELS,
  INCIDENT_PARTY_KIND_LABELS,
  INCIDENT_PARTY_ROLE_LABELS,
  INCIDENT_TRIAGE_TARGET_LABELS,
  IncidentPartySchema,
  ReportIncidentSchema,
  type IncidentDetail,
  type IncidentLevel,
  type IncidentPartyKind,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { FormErrorSummary, toOptions, useApiForm } from "@/components/form";
import { Button } from "@/components/ui/button";
import { apiGetClient, apiSend } from "@/lib/api-client";

type Location = { id: string; name: string; rooms: { id: string; code: string; name: string }[] };
type Handler = { userId: string; name: string; position: string; security: boolean };

const inputCls = "h-11 w-full rounded-lg border bg-background px-3 text-base text-foreground";
const areaCls = "min-h-24 w-full rounded-lg border bg-background px-3 py-2 text-base text-foreground";
const DRAFT_KEY = "elvara.incident-draft.v1";

function Field({ label, required, error, hint, children, className = "" }: { label: string; required?: boolean; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-sm ${className}`}>
      <span className="font-medium">{label}{required && <span className="text-destructive"> *</span>}</span>
      {children}
      {hint && !error && <span className="text-xs text-muted-foreground">{hint}</span>}
      {error && <span className="text-xs text-destructive">{error}</span>}
    </label>
  );
}

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

/** Kirim satu aksi, muat ulang data server, tampilkan galat (termasuk 409 versi). */
function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (method: "POST" | "PUT" | "DELETE", path: string, body: unknown, after?: () => void) =>
    start(async () => {
      setError(null);
      const res = await apiSend(method, path, body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe ? `${res.error.message} ${fe}` : res.error.message);
      }
      after?.();
      router.refresh();
    });
  return { pending, error, send };
}

// ───────────── Lapor insiden (FR-31.1) ─────────────

function subscribeStorage(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}
function readDraft() {
  try {
    return localStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}
function parseDraft(raw: string): Draft | null {
  try {
    const d = JSON.parse(raw) as Draft;
    return d && (d.title || d.description) ? d : null;
  } catch {
    return null;
  }
}

type Draft = { category: string; level: string; occurredDate: string; occurredTime: string; buildingId: string; roomId: string; locationNote: string; title: string; description: string; initialAction: string; referral: boolean };
const empty = (buildingId: string): Draft => ({ category: "", level: "", occurredDate: "", occurredTime: "", buildingId, roomId: "", locationNote: "", title: "", description: "", initialAction: "", referral: false });

/**
 * Formulir satu kolom untuk tablet/ponsel. Draf disimpan di perangkat ini (localStorage) agar tidak hilang bila
 * koneksi putus atau halaman tertutup; dihapus setelah terkirim.
 */
export function ReportIncidentForm({ locations, defaultBuildingId }: { locations: Location[]; defaultBuildingId: string }) {
  const router = useRouter();
  const form = useApiForm();
  const [d, setD] = useState<Draft>(() => empty(defaultBuildingId));
  const [touched, setTouched] = useState(false);
  // Draf tersimpan dibaca dari perangkat setelah hidrasi (server: tidak ada draf).
  const savedRaw = useSyncExternalStore(subscribeStorage, readDraft, () => null);
  const saved = !touched && savedRaw ? parseDraft(savedRaw) : null;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setTouched(true);
    setD((prev) => {
      const next = { ...prev, [k]: v, ...(k === "buildingId" ? { roomId: "" } : {}) };
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
      } catch {
        /* penyimpanan penuh/dimatikan */
      }
      return next;
    });
  };
  const e = form.fieldErrors;
  const rooms = locations.find((l) => l.id === d.buildingId)?.rooms ?? [];
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const values = {
          category: d.category || undefined,
          level: d.level || undefined,
          occurredDate: d.occurredDate || null,
          occurredTime: d.occurredTime || null,
          buildingId: d.buildingId || null,
          roomId: d.roomId || null,
          locationNote: d.locationNote || null,
          title: d.title,
          description: d.description,
          initialAction: d.initialAction || null,
          referral: d.referral,
        };
        const res = await form.run<{ id: string; incidentNo: string }>({ schema: ReportIncidentSchema, values, send: (v) => apiSend("POST", "/security/incidents", v) });
        if (!res) return;
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          /* abaikan */
        }
        router.push(`/security/incidents/${res.id}?baru=1`);
      }}
    >
      {saved && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg border bg-accent p-3 text-sm text-accent-foreground">
          Ada draf laporan yang belum terkirim di perangkat ini{saved.title ? `: "${saved.title}"` : ""}.
          <button type="button" className="font-medium underline" onClick={() => { setD({ ...empty(defaultBuildingId), ...saved }); setTouched(true); }}>Pulihkan draf</button>
          <button type="button" className="underline" onClick={() => { localStorage.removeItem(DRAFT_KEY); setTouched(true); }}>Buang</button>
        </p>
      )}
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <Field label="Kategori" required error={e.category?.[0]}>
        <select value={d.category} onChange={(x) => set("category", x.target.value)} className={inputCls} aria-invalid={e.category ? true : undefined}>
          <option value="">Pilih kategori</option>
          {toOptions(INCIDENT_CATEGORY_LABELS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="mb-1 font-medium">Tingkat <span className="text-destructive">*</span></legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {INCIDENT_LEVELS.map((l: IncidentLevel) => (
            <label key={l} className={`flex min-h-12 cursor-pointer flex-col justify-center rounded-lg border px-3 py-2 ${d.level === l ? "border-primary bg-accent" : ""}`}>
              <span className="flex items-center gap-2 text-base font-medium">
                <input type="radio" name="level" value={l} checked={d.level === l} onChange={() => set("level", l)} className="size-5 accent-primary" />
                {INCIDENT_LEVEL_LABELS[l]}
              </span>
              <span className="text-xs text-muted-foreground">Dipilah dalam {INCIDENT_TRIAGE_TARGET_LABELS[l]}</span>
            </label>
          ))}
        </div>
        {e.level && <span className="text-xs text-destructive">{e.level[0]}</span>}
        <span className="text-xs text-muted-foreground">Tinggi dan darurat langsung diberitahukan ke koordinator dan kepala sekolah. Keadaan darurat tetap ditangani dulu sesuai SOP sekolah.</span>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tanggal kejadian" hint="Kosongkan bila baru saja terjadi." error={e.occurredDate?.[0]}>
          <input type="date" value={d.occurredDate} onChange={(x) => set("occurredDate", x.target.value)} className={inputCls} />
        </Field>
        <Field label="Jam kejadian" error={e.occurredTime?.[0]}>
          <input type="time" value={d.occurredTime} onChange={(x) => set("occurredTime", x.target.value)} className={inputCls} />
        </Field>
        <Field label="Gedung" error={e.buildingId?.[0]}>
          <select value={d.buildingId} onChange={(x) => set("buildingId", x.target.value)} className={inputCls}>
            <option value="">Di luar gedung / tidak tahu</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="Ruang (opsional)" error={e.roomId?.[0]}>
          <select value={d.roomId} onChange={(x) => set("roomId", x.target.value)} className={inputCls} disabled={!d.buildingId}>
            <option value="">{d.buildingId ? "Tidak di ruang tertentu" : "Pilih gedung dulu"}</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Keterangan lokasi" hint='mis. "parkir motor", "gerbang belakang"' error={e.locationNote?.[0]}>
        <input value={d.locationNote} onChange={(x) => set("locationNote", x.target.value)} maxLength={120} className={inputCls} />
      </Field>
      <Field label="Judul singkat" required error={e.title?.[0]}>
        <input value={d.title} onChange={(x) => set("title", x.target.value)} maxLength={120} className={inputCls} aria-invalid={e.title ? true : undefined} />
      </Field>
      <Field label="Uraian kejadian" required hint="Apa yang terjadi, siapa yang terlibat, apa yang terlihat." error={e.description?.[0]}>
        <textarea value={d.description} onChange={(x) => set("description", x.target.value)} maxLength={4000} className={areaCls} aria-invalid={e.description ? true : undefined} />
      </Field>
      <Field label="Tindakan awal (opsional)" error={e.initialAction?.[0]}>
        <textarea value={d.initialAction} onChange={(x) => set("initialAction", x.target.value)} maxLength={2000} className={areaCls} />
      </Field>
      <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
        <input type="checkbox" checked={d.referral} onChange={(x) => set("referral", x.target.checked)} className="mt-0.5 size-6 accent-primary" />
        <span>
          <span className="font-medium">Perlu rujukan keselamatan siswa</span>
          <span className="block text-xs text-muted-foreground">Centang bila menyangkut kekerasan terhadap siswa, perundungan, atau cedera siswa. Uraian, pihak terlibat, dan bukti hanya terbaca Anda, koordinator, dan kepala sekolah.</span>
        </span>
      </label>
      <Button type="submit" size="lg" className="h-12 text-base" disabled={form.pending}>{form.pending ? "Mengirim…" : "Kirim laporan insiden"}</Button>
    </form>
  );
}

// ───────────── Penanganan (FR-31.5, FR-31.6, FR-31.7) ─────────────

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function IncidentActions({ d, handlers, rooms }: { d: IncidentDetail; handlers: Handler[] | null; rooms: { value: string; label: string }[] }) {
  const { pending, error, send } = useSend();
  const [note, setNote] = useState("");
  const [level, setLevel] = useState<IncidentLevel>(d.level);
  const [handler, setHandler] = useState(d.handler?.userId ?? "");
  const [triageNote, setTriageNote] = useState("");
  const [summary, setSummary] = useState("");
  const [reason, setReason] = useState("");
  const [refReason, setRefReason] = useState("");
  const [room, setRoom] = useState(d.room?.id ?? "");
  const [ticket, setTicket] = useState<string | null>(null);
  const v = d.version;
  const ids = { note: useId(), handler: useId(), level: useId() };
  const any = Object.values(d.can).some(Boolean);
  if (!any) return null;
  return (
    <div className="flex flex-col gap-4">
      <ErrorText error={error} />
      {d.can.triage && handlers && (
        <Panel title={d.status === "REPORTED" || d.status === "REOPENED" ? "Pemilahan" : "Ubah tingkat atau penangan"}>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/incidents/${d.id}/triage`, { version: v, level, handlerUserId: handler, note: triageNote.trim() || null }, () => setTriageNote("")); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label htmlFor={ids.level} className="flex flex-col gap-1 text-sm font-medium">Tingkat akhir
                <select id={ids.level} value={level} onChange={(e) => setLevel(e.target.value as IncidentLevel)} className={inputCls}>
                  {INCIDENT_LEVELS.map((l) => <option key={l} value={l}>{INCIDENT_LEVEL_LABELS[l]}</option>)}
                </select>
              </label>
              <label htmlFor={ids.handler} className="flex flex-col gap-1 text-sm font-medium">Penangan
                <select id={ids.handler} value={handler} onChange={(e) => setHandler(e.target.value)} className={inputCls} required>
                  <option value="">Pilih penangan</option>
                  <optgroup label="Petugas keamanan">{handlers.filter((h) => h.security).map((h) => <option key={h.userId} value={h.userId}>{h.name}</option>)}</optgroup>
                  <optgroup label="Pegawai lain">{handlers.filter((h) => !h.security).map((h) => <option key={h.userId} value={h.userId}>{h.name} · {h.position}</option>)}</optgroup>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm font-medium">Catatan pemilahan (opsional)
              <input value={triageNote} onChange={(e) => setTriageNote(e.target.value)} maxLength={1000} className={inputCls} />
            </label>
            <Button type="submit" disabled={pending || !handler} className="self-start">Simpan pemilahan</Button>
            <p className="text-xs text-muted-foreground">Penangan diberi tahu lewat notifikasi. Penangan yang bukan petugas keamanan hanya melihat insiden yang ditugaskan kepadanya.</p>
          </form>
        </Panel>
      )}
      {d.can.note && (
        <Panel title="Catatan tindakan">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/incidents/${d.id}/notes`, { version: v, note: note.trim() }, () => setNote("")); }}>
            <label htmlFor={ids.note} className="sr-only">Catatan tindakan</label>
            <textarea id={ids.note} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className={areaCls} placeholder="Apa yang sudah dilakukan?" />
            <Button type="submit" disabled={pending || note.trim().length < 3} className="self-start">Tambah catatan</Button>
            {d.status === "TRIAGED" && <p className="text-xs text-muted-foreground">Catatan pertama penangan mengubah status menjadi ditangani.</p>}
          </form>
        </Panel>
      )}
      {d.can.resolve && (
        <Panel title="Selesaikan insiden">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/incidents/${d.id}/resolve`, { version: v, summary: summary.trim() }); }}>
            <label className="flex flex-col gap-1 text-sm font-medium">Ringkasan tindakan <span className="text-xs font-normal text-muted-foreground">Wajib, minimal 10 karakter. Pelapor dan penangan diberi tahu.</span>
              <textarea value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} className={areaCls} />
            </label>
            <Button type="submit" disabled={pending || summary.trim().length < 10} className="self-start">Tandai selesai</Button>
          </form>
        </Panel>
      )}
      {d.can.reopen && (
        <Panel title="Buka kembali">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/incidents/${d.id}/reopen`, { version: v, reason: reason.trim() }); }}>
            <label className="flex flex-col gap-1 text-sm font-medium">Alasan
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={inputCls} />
            </label>
            <Button type="submit" variant="outline" disabled={pending || reason.trim().length < 5} className="self-start">Buka kembali</Button>
          </form>
        </Panel>
      )}
      {d.can.referral && (
        <Panel title="Rujukan keselamatan siswa">
          {d.referral ? (
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); send("PUT", `/security/incidents/${d.id}/referral`, { version: v, referral: false, reason: refReason.trim() }); }}>
              <p className="text-sm">Uraian, pihak terlibat, dan bukti dibatasi untuk pelapor, koordinator, dan kepala sekolah.</p>
              <label className="flex flex-col gap-1 text-sm font-medium">Alasan mencabut tanda
                <input value={refReason} onChange={(e) => setRefReason(e.target.value)} maxLength={500} className={inputCls} />
              </label>
              <Button type="submit" variant="outline" disabled={pending || refReason.trim().length < 5} className="self-start">Cabut tanda rujukan</Button>
            </form>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm">Tandai bila insiden menyangkut kekerasan terhadap siswa, perundungan, atau cedera siswa.</p>
              <ConfirmButton label="Tandai perlu rujukan" disabled={pending} confirm="Batasi uraian, pihak terlibat, dan bukti hanya untuk pelapor, koordinator, dan kepala sekolah?" confirmLabel="Ya, tandai" onConfirm={() => send("PUT", `/security/incidents/${d.id}/referral`, { version: v, referral: true })} />
            </div>
          )}
        </Panel>
      )}
      {d.can.ticket && (
        <Panel title="Tiket perbaikan">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/incidents/${d.id}/ticket`, { version: v, roomId: room || null }, () => setTicket("Tiket perbaikan dibuat dan ditautkan.")); }}>
            <p className="text-sm text-muted-foreground">Untuk kerusakan: buat tiket di modul pemeliharaan dengan lokasi dan uraian terisi dari insiden ini.</p>
            <label className="flex flex-col gap-1 text-sm font-medium">Ruang
              <select value={room} onChange={(e) => setRoom(e.target.value)} className={inputCls}>
                <option value="">Pilih ruang</option>
                {rooms.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </label>
            <Button type="submit" variant="outline" disabled={pending || !room} className="self-start">Buat tiket perbaikan</Button>
            {ticket && <p role="status" className="text-sm">{ticket}</p>}
          </form>
        </Panel>
      )}
    </div>
  );
}

// ───────────── Pihak terlibat (FR-31.3) ─────────────

type PartyOption = { id: string; name: string; detail: string | null };

export function PartyForm({ incidentId }: { incidentId: string }) {
  const router = useRouter();
  const form = useApiForm();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<IncidentPartyKind>("STUDENT");
  const [role, setRole] = useState("");
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<PartyOption[]>([]);
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!open || kind === "OTHER") return;
    const t = setTimeout(async () => {
      const r = await apiGetClient<PartyOption[]>(`/security/incidents/party-options?kind=${kind}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`);
      setOptions(r.ok ? r.data : []);
    }, 250);
    return () => clearTimeout(t);
  }, [open, kind, q]);
  if (!open) return <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setOpen(true)}>Tambah pihak terlibat</Button>;
  const e = form.fieldErrors;
  const idKey = kind === "STUDENT" ? "studentId" : kind === "EMPLOYEE" ? "employeeId" : "visitId";
  return (
    <form
      noValidate
      className="flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const values = { kind, role: role || undefined, ...(kind === "OTHER" ? { name } : { [idKey]: picked || null }), note: note || null };
        const res = await form.run({ schema: IncidentPartySchema, values, send: (v) => apiSend("POST", `/security/incidents/${incidentId}/parties`, v) });
        if (!res) return;
        setPicked(""); setName(""); setNote(""); setQ(""); setRole(""); setOpen(false);
        router.refresh();
      }}
    >
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Jenis">
          <select value={kind} onChange={(x) => { setKind(x.target.value as IncidentPartyKind); setPicked(""); setOptions([]); setQ(""); }} className={inputCls}>
            {toOptions(INCIDENT_PARTY_KIND_LABELS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Peran" required error={e.role?.[0]}>
          <select value={role} onChange={(x) => setRole(x.target.value)} className={inputCls}>
            <option value="">Pilih peran</option>
            {toOptions(INCIDENT_PARTY_ROLE_LABELS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {kind === "OTHER" ? (
          <Field label="Nama" required error={e.name?.[0]} className="sm:col-span-2">
            <input value={name} onChange={(x) => setName(x.target.value)} maxLength={120} className={inputCls} />
          </Field>
        ) : (
          <>
            <Field label={kind === "VISITOR" ? "Cari nama tamu (30 hari terakhir)" : "Cari nama"}>
              <input value={q} onChange={(x) => setQ(x.target.value)} className={inputCls} autoComplete="off" />
            </Field>
            <Field label={INCIDENT_PARTY_KIND_LABELS[kind]} required error={e[idKey]?.[0]}>
              <select value={picked} onChange={(x) => setPicked(x.target.value)} className={inputCls}>
                <option value="">{options.length ? "Pilih" : "Tidak ada hasil"}</option>
                {options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.detail ? ` · ${o.detail}` : ""}</option>)}
              </select>
            </Field>
          </>
        )}
        <Field label="Keterangan (opsional)" className="sm:col-span-2">
          <input value={note} onChange={(x) => setNote(x.target.value)} maxLength={300} className={inputCls} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={form.pending}>Simpan pihak</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { form.reset(); setOpen(false); }}>Batal</Button>
      </div>
      <p className="text-xs text-muted-foreground">Wali siswa tidak diberi tahu otomatis. Koordinator dapat mengirim pemberitahuan ke wali dari daftar pihak terlibat, dengan pesan yang ia tulis sendiri.</p>
    </form>
  );
}

export function RemovePartyButton({ incidentId, partyId, name }: { incidentId: string; partyId: string; name: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col">
      <ConfirmButton label="Hapus" disabled={pending} confirm={`Hapus ${name} dari pihak terlibat?`} confirmLabel="Ya, hapus" onConfirm={() => send("DELETE", `/security/incidents/${incidentId}/parties/${partyId}`, undefined)} />
      <ErrorText error={error} />
    </span>
  );
}

/** Koordinator memberi tahu wali siswa yang terlibat (sekali per pihak). Pesan tidak memuat uraian insiden. */
export function NotifyGuardians({ incidentId, partyId, name, recipients }: { incidentId: string; partyId: string; name: string; recipients: number }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const id = useId();
  if (!open) return <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Beri tahu wali</Button>;
  return (
    <form className="flex w-full flex-col gap-2 rounded-lg border p-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/incidents/${incidentId}/parties/${partyId}/notify-guardians`, { message: message.trim() }, () => setOpen(false)); }}>
      <label htmlFor={id} className="text-sm font-medium">Pesan untuk wali {name} ({recipients} akun)</label>
      <textarea id={id} required minLength={20} maxLength={600} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className="w-full rounded-lg border bg-background p-2 text-sm" placeholder="Mohon Bapak/Ibu menghubungi wali kelas hari ini terkait kejadian di sekolah. Anak dalam keadaan baik." />
      <p className="text-xs text-muted-foreground">Ditulis sendiri; jangan cantumkan nama siswa lain atau uraian yang dibatasi. Dikirim sekali dan tercatat di riwayat.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Mengirim…" : "Kirim ke wali"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}
