"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  ALARM_KIND_LABELS,
  AlarmIncidentSchema,
  CAMERA_STATUS_LABELS,
  CameraSchema,
  CameraUpdateSchema,
  FootageRequestSchema,
  INCIDENT_LEVEL_LABELS,
  RaiseAlarmSchema,
  type AlarmView,
  type CameraView,
  type FootageRequestView,
} from "@smart-school/contracts";
import { CheckboxField, SelectField, TextAreaField, TextField, toOptions } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { apiSend } from "@/lib/api-client";

type Opt = { value: string; label: string };
const inputCls = "h-9 rounded-md border bg-background px-2 text-sm text-foreground";

function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = <T,>(path: string, body: unknown, after?: (data: T) => void) =>
    start(async () => {
      setError(null);
      const res = await apiSend<T>("POST", path, body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe ? `${res.error.message} ${fe}` : res.error.message);
      }
      after?.(res.data);
      router.refresh();
    });
  return { pending, error, send };
}

type Sender = ReturnType<typeof useSend>;

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

// ───────────── Alarm ─────────────

export function RaiseAlarmForm({ buildings, canTest }: { buildings: Opt[]; canTest: boolean }) {
  return (
    <InlineForm
      path="/security/alarms"
      schema={RaiseAlarmSchema}
      submitLabel="Catat alarm"
      booleans={["isTest"]}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      fields={(e) => (
        <>
          <SelectField name="kind" label="Jenis" required placeholder="Pilih jenis" options={toOptions(ALARM_KIND_LABELS)} errors={e} />
          <SelectField name="buildingId" label="Gedung" required placeholder="Pilih gedung" options={buildings} errors={e} />
          <TextField name="note" label="Catatan (opsional)" placeholder="mis. Asap di lantai 2" errors={e} />
          {canTest && <CheckboxField name="isTest" label="Alarm uji" description="Ditandai UJI, tidak dieskalasi, tidak masuk statistik." />}
        </>
      )}
    />
  );
}

const OUTCOME_OPTIONS: Opt[] = [
  { value: "FALSE_ALARM", label: "Alarm palsu" },
  { value: "HANDLED", label: "Ditangani" },
];

/** Pengiriman dipegang induk: form ini dilepas setelah berhasil, sebelum data dimuat ulang. */
function CloseAlarm({ id, onDone, s: { pending, error, send } }: { id: string; onDone: () => void; s: Sender }) {
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(`/security/alarms/${id}/close`, { outcome, note: note.trim() }, onDone); }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Hasil
        <select required value={outcome} onChange={(e) => setOutcome(e.target.value)} className={inputCls}>
          <option value="">Pilih hasil</option>
          {OUTCOME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Catatan pemeriksaan
        <input required minLength={3} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} w-64`} />
      </label>
      <Button type="submit" size="sm" disabled={pending}>Tutup alarm</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>Batal</Button>
      <ErrorText error={error} />
    </form>
  );
}

function AlarmIncident({ a, onDone }: { a: AlarmView; onDone: () => void }) {
  return (
    <InlineForm<{ id: string; incidentNo: string }>
      path={`/security/alarms/${a.id}/incident`}
      schema={AlarmIncidentSchema}
      submitLabel="Buat insiden"
      cancelable
      onCancel={onDone}
      redirect={(r) => `/security/incidents/${r.id}`}
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <SelectField name="level" label="Tingkat" required defaultValue={a.kind === "FIRE" ? "EMERGENCY" : "HIGH"} options={toOptions(INCIDENT_LEVEL_LABELS)} errors={e} />
          <TextField name="title" label="Judul" required defaultValue={`Alarm ${ALARM_KIND_LABELS[a.kind].toLowerCase()} di ${a.building.name}`} errors={e} />
          <div className="sm:col-span-2"><TextAreaField name="description" label="Uraian" required defaultValue={a.note ?? ""} errors={e} /></div>
        </>
      )}
    />
  );
}

export function AlarmActions({ a }: { a: AlarmView }) {
  const s = useSend();
  const { pending, error, send } = s;
  const [mode, setMode] = useState<"none" | "close" | "incident">("none");
  if (mode === "close") return <CloseAlarm id={a.id} onDone={() => setMode("none")} s={s} />;
  if (mode === "incident") return <AlarmIncident a={a} onDone={() => setMode("none")} />;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {a.can.acknowledge && <Button type="button" size="sm" disabled={pending} onClick={() => send(`/security/alarms/${a.id}/acknowledge`, {})}>Akui alarm</Button>}
      {a.can.close && <Button type="button" size="sm" variant="outline" onClick={() => setMode("close")}>Tutup dengan hasil</Button>}
      {a.can.incident && <Button type="button" size="sm" variant="outline" onClick={() => setMode("incident")}>Jadikan insiden</Button>}
      <ErrorText error={error} />
    </div>
  );
}

// ───────────── Kamera ─────────────

export function CameraForm({ buildings, rooms }: { buildings: Opt[]; rooms: Opt[] }) {
  return (
    <InlineForm
      path="/security/cameras"
      schema={CameraSchema}
      submitLabel="Tambah kamera"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="name" label="Nama kamera" required placeholder="mis. CAM-01 Gerbang depan" errors={e} />
          <SelectField name="buildingId" label="Gedung" required placeholder="Pilih gedung" options={buildings} errors={e} />
          <SelectField name="roomId" label="Ruang (opsional)" placeholder="Tanpa ruang" options={rooms} errors={e} />
          <TextField name="coverage" label="Area yang direkam" required placeholder="mis. Gerbang dan area parkir depan" errors={e} />
          <TextField name="operator" label="Pemilik operasional" required placeholder="mis. Tim sarpras" errors={e} />
          <TextField name="systemRef" label="Kode di sistem CCTV" required placeholder="mis. NVR1-CH03" errors={e} />
        </>
      )}
    />
  );
}

export function CameraEdit({ c }: { c: CameraView }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-primary">Ubah</summary>
      <div className="mt-3">
        <InlineForm
          method="PUT"
          path={`/security/cameras/${c.id}`}
          schema={CameraUpdateSchema}
          submitLabel="Simpan"
          resetOnSuccess={false}
          transform={(v) => ({ ...v, version: c.version })}
          className="grid gap-3 sm:grid-cols-2"
          fields={(e) => (
            <>
              <TextField name="name" label="Nama" required defaultValue={c.name} errors={e} />
              <SelectField name="status" label="Status" required defaultValue={c.status} options={toOptions(CAMERA_STATUS_LABELS)} errors={e} />
              <TextField name="coverage" label="Area yang direkam" required defaultValue={c.coverage} errors={e} />
              <TextField name="operator" label="Pemilik operasional" required defaultValue={c.operator} errors={e} />
              <TextField name="systemRef" label="Kode di sistem CCTV" required defaultValue={c.systemRef} errors={e} />
            </>
          )}
        />
      </div>
    </details>
  );
}

// ───────────── Permintaan rekaman ─────────────

/** `datetime-local` (waktu peramban) → ISO. */
const iso = (v: unknown) => (typeof v === "string" && v ? new Date(v).toISOString() : v);

export function FootageRequestForm({ cameras, incidents, incidentRequired, defaultIncident }: { cameras: Opt[]; incidents: Opt[]; incidentRequired: boolean; defaultIncident?: string }) {
  return (
    <InlineForm<{ id: string }>
      path="/security/footage-requests"
      schema={FootageRequestSchema}
      submitLabel="Ajukan permintaan"
      transform={(v) => ({ ...v, fromAt: iso(v.fromAt), toAt: iso(v.toAt) })}
      redirect={(r) => `/security/footage-requests/${r.id}`}
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <SelectField name="cameraId" label="Kamera" required placeholder="Pilih kamera" options={cameras} errors={e} />
          <SelectField name="incidentId" label={incidentRequired ? "Insiden yang Anda tangani" : "Insiden terkait (opsional)"} required={incidentRequired} placeholder={incidentRequired ? "Pilih insiden" : "Tanpa insiden"} defaultValue={defaultIncident} options={incidents} errors={e} />
          <TextField name="fromAt" label="Dari" type="datetime-local" required errors={e} />
          <TextField name="toAt" label="Sampai" type="datetime-local" required errors={e} />
          <div className="sm:col-span-2"><TextAreaField name="reason" label="Alasan" required errors={e} description="Untuk apa rekaman ini dibutuhkan. Dibaca penyetuju." /></div>
        </>
      )}
    />
  );
}

function NoteStep({ label, field, min, path, extra, onDone, submit, s: { pending, error, send } }: { label: string; field: string; min: number; path: string; extra: Record<string, unknown>; onDone: () => void; submit: string; s: Sender }) {
  const [v, setV] = useState("");
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(path, { ...extra, [field]: v.trim() }, onDone); }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {label}
        <input required minLength={min} value={v} onChange={(e) => setV(e.target.value)} className={`${inputCls} w-72`} />
      </label>
      <Button type="submit" size="sm" disabled={pending}>{submit}</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>Batal</Button>
      <ErrorText error={error} />
    </form>
  );
}

export function FootageActions({ r }: { r: FootageRequestView }) {
  const s = useSend();
  const [mode, setMode] = useState<"none" | "approve" | "reject" | "secure" | "cancel">("none");
  const base = `/security/footage-requests/${r.id}`;
  const done = () => setMode("none");
  if (mode === "approve") return <NoteStep label="Alasan persetujuan" field="note" min={5} path={`${base}/decision`} extra={{ version: r.version, approve: true }} s={s} onDone={done} submit="Setujui" />;
  if (mode === "reject") return <NoteStep label="Alasan penolakan" field="note" min={5} path={`${base}/decision`} extra={{ version: r.version, approve: false }} s={s} onDone={done} submit="Tolak" />;
  if (mode === "secure") return <NoteStep label="Lokasi penyimpanan di sistem CCTV" field="storageLocation" min={5} path={`${base}/secure`} extra={{ version: r.version }} s={s} onDone={done} submit="Tandai diamankan" />;
  if (mode === "cancel") return <NoteStep label="Alasan pembatalan" field="reason" min={5} path={`${base}/cancel`} extra={{ version: r.version }} s={s} onDone={done} submit="Batalkan permintaan" />;
  if (!r.can.decide && !r.can.secure && !r.can.cancel) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {r.can.decide && <Button type="button" size="sm" onClick={() => setMode("approve")}>Setujui</Button>}
      {r.can.decide && <Button type="button" size="sm" variant="outline" onClick={() => setMode("reject")}>Tolak</Button>}
      {r.can.secure && <Button type="button" size="sm" onClick={() => setMode("secure")}>Tandai rekaman diamankan</Button>}
      {r.can.cancel && <Button type="button" size="sm" variant="outline" onClick={() => setMode("cancel")}>Batalkan</Button>}
    </div>
  );
}
