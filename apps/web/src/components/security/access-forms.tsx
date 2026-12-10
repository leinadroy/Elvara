"use client";

import QRCode from "qrcode";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { Camera, CameraOff, Keyboard } from "lucide-react";
import {
  ACCESS_DEVICE_KIND_LABELS,
  ACCESS_DIRECTION_LABELS,
  ACCESS_SUBJECT_KIND_LABELS,
  AccessDeviceSchema,
  AccessPointSchema,
  AccessPointUpdateSchema,
  type AccessPointOption,
  type AccessPointView,
  type DeviceSecretView,
  type IssueCardsResult,
  type PersonPick,
  type ScanResult,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { CheckboxField, SelectField, TextField, toOptions } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { apiGetClient, apiSend } from "@/lib/api-client";
import { AccessDecisionBadge } from "./access-bits";

type Opt = { value: string; label: string };
const inputCls = "h-11 rounded-lg border bg-background px-3 text-base text-foreground";

function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = <T,>(method: "POST" | "PUT", path: string, body: unknown, after?: (data: T) => void) =>
    start(async () => {
      setError(null);
      const res = await apiSend<T>(method, path, body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe ? `${res.error.message} ${fe}` : res.error.message);
      }
      after?.(res.data);
      router.refresh();
    });
  return { pending, error, send };
}

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

// ───────────── Titik akses dan perangkat ─────────────

const DIRECTION_OPTIONS = toOptions(ACCESS_DIRECTION_LABELS);

export function AccessPointForm({ buildings, posts }: { buildings: Opt[]; posts: Opt[] }) {
  return (
    <InlineForm
      path="/security/access-points"
      schema={AccessPointSchema}
      submitLabel="Tambah titik akses"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      fields={(e) => (
        <>
          <SelectField name="buildingId" label="Gedung" required placeholder="Pilih gedung" options={buildings} errors={e} />
          <TextField name="code" label="Kode" required placeholder="mis. GD-UTAMA" errors={e} />
          <TextField name="name" label="Nama" required placeholder="mis. Gerbang depan" errors={e} />
          <SelectField name="direction" label="Arah" required defaultValue="BOTH" options={DIRECTION_OPTIONS} errors={e} />
          <TextField name="opensAt" label="Jam buka" type="time" required defaultValue="05:30" errors={e} />
          <TextField name="closesAt" label="Jam tutup" type="time" required defaultValue="18:00" errors={e} />
          <SelectField name="postId" label="Pos jaga (opsional)" placeholder="Tanpa pos" options={posts} errors={e} description="Petugas di pos ini yang memindai kartu di titik ini." />
        </>
      )}
    />
  );
}

export function AccessPointEdit({ point, posts }: { point: AccessPointView; posts: Opt[] }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-primary">Ubah titik</summary>
      <div className="mt-3">
        <InlineForm
          method="PUT"
          path={`/security/access-points/${point.id}`}
          schema={AccessPointUpdateSchema}
          submitLabel="Simpan"
          resetOnSuccess={false}
          booleans={["isActive"]}
          transform={(v) => ({ ...v, version: point.version })}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          fields={(e) => (
            <>
              <TextField name="name" label="Nama" required defaultValue={point.name} errors={e} />
              <SelectField name="direction" label="Arah" required defaultValue={point.direction} options={DIRECTION_OPTIONS} errors={e} />
              <SelectField name="postId" label="Pos jaga" placeholder="Tanpa pos" defaultValue={point.post?.id ?? ""} options={posts} errors={e} />
              <TextField name="opensAt" label="Jam buka" type="time" required defaultValue={point.opensAt} errors={e} />
              <TextField name="closesAt" label="Jam tutup" type="time" required defaultValue={point.closesAt} errors={e} />
              <CheckboxField name="isActive" label="Titik aktif" defaultChecked={point.isActive} />
            </>
          )}
        />
      </div>
    </details>
  );
}

/** Kunci perangkat ditampilkan sekali; setelah halaman ditutup tidak bisa dilihat lagi. */
function DeviceKeyBox({ secret, onClose }: { secret: DeviceSecretView; onClose: () => void }) {
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border border-primary/40 bg-accent p-3 text-sm text-accent-foreground">
      <p className="font-medium">Salin sekarang. Kunci ini tidak ditampilkan lagi.</p>
      <dl className="grid gap-1 font-mono text-xs sm:grid-cols-[8rem_1fr]">
        <dt className="font-sans text-muted-foreground">X-Device-Id</dt>
        <dd className="break-all">{secret.deviceId}</dd>
        <dt className="font-sans text-muted-foreground">X-Device-Key</dt>
        <dd className="break-all">{secret.key}</dd>
      </dl>
      <div><Button type="button" size="sm" variant="outline" onClick={onClose}>Sudah saya simpan</Button></div>
    </div>
  );
}

export function DeviceForm({ accessPointId }: { accessPointId: string }) {
  const [secret, setSecret] = useState<DeviceSecretView | null>(null);
  if (secret) return <DeviceKeyBox secret={secret} onClose={() => setSecret(null)} />;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-primary">Tambah perangkat</summary>
      <div className="mt-3">
        <InlineForm<DeviceSecretView>
          path="/security/access-devices"
          schema={AccessDeviceSchema}
          submitLabel="Daftarkan perangkat"
          className="grid gap-3 sm:grid-cols-3"
          transform={(v) => ({ ...v, accessPointId })}
          onSuccess={setSecret}
          fields={(e) => (
            <>
              <TextField name="name" label="Nama perangkat" required placeholder="mis. Pembaca kartu gerbang 1" errors={e} />
              <SelectField name="kind" label="Jenis" required defaultValue="CARD_READER" options={toOptions(ACCESS_DEVICE_KIND_LABELS)} errors={e} />
              <TextField name="deviceRef" label="Nomor seri (opsional)" errors={e} />
            </>
          )}
        />
      </div>
    </details>
  );
}

export function DeviceActions({ id, name, isActive }: { id: string; name: string; isActive: boolean }) {
  const { pending, error, send } = useSend();
  const [secret, setSecret] = useState<DeviceSecretView | null>(null);
  if (secret) return <DeviceKeyBox secret={secret} onClose={() => setSecret(null)} />;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <ConfirmButton label="Ganti kunci" disabled={pending} confirm={`Ganti kunci ${name}? Kunci lama langsung tidak berlaku; perangkat harus diatur ulang.`} onConfirm={() => send<DeviceSecretView>("POST", `/security/access-devices/${id}/rotate-key`, {}, setSecret)} />
      <ConfirmButton label={isActive ? "Nonaktifkan" : "Aktifkan"} disabled={pending} confirm={isActive ? `Nonaktifkan ${name}? Event dari perangkat ini akan ditolak.` : `Aktifkan ${name}?`} onConfirm={() => send("PUT", `/security/access-devices/${id}/status`, { isActive: !isActive })} />
      <ErrorText error={error} />
    </span>
  );
}

// ───────────── Kartu akses ─────────────

export function IssueCardsForm({ classes }: { classes: Opt[] }) {
  const { pending, error, send } = useSend();
  const [target, setTarget] = useState<"CLASS" | "ALL_EMPLOYEES">("CLASS");
  const [classGroupId, setClassGroupId] = useState("");
  const [reissue, setReissue] = useState(false);
  const [done, setDone] = useState<IssueCardsResult | null>(null);
  const tId = useId();
  const cId = useId();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setDone(null);
        send<IssueCardsResult>("POST", "/security/access-cards/issue", { target, classGroupId: target === "CLASS" ? classGroupId : null, reissue }, setDone);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label htmlFor={tId} className="flex flex-col gap-1 text-sm">
          Untuk
          <select id={tId} value={target} onChange={(e) => setTarget(e.target.value as typeof target)} className={inputCls}>
            <option value="CLASS">Siswa satu rombel</option>
            <option value="ALL_EMPLOYEES">Semua pegawai aktif</option>
          </select>
        </label>
        {target === "CLASS" && (
          <label htmlFor={cId} className="flex flex-col gap-1 text-sm">
            Rombel
            <select id={cId} required value={classGroupId} onChange={(e) => setClassGroupId(e.target.value)} className={inputCls}>
              <option value="">Pilih rombel</option>
              {classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 self-end pb-3 text-sm">
          <input type="checkbox" checked={reissue} onChange={(e) => setReissue(e.target.checked)} className="size-4" />
          Ganti juga kartu yang masih aktif
        </label>
      </div>
      <p className="text-xs text-muted-foreground">Bawaan: hanya orang yang belum punya kartu aktif. Bila dicentang, kartu lama dicabut dan diganti kartu baru.</p>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Menerbitkan…" : "Terbitkan kartu"}</Button>
        {done && <p role="status" className="text-sm text-muted-foreground">Terbit {done.issued}, diganti {done.reissued}, dilewati {done.skipped}.</p>}
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function RevokeCardAction({ id, name }: { id: string; name: string }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>Cabut</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/access-cards/${id}/revoke`, { reason: reason.trim() }, () => setOpen(false)); }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Alasan mencabut kartu {name}
        <input required minLength={5} value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-64 rounded-md border bg-background px-2 text-sm text-foreground" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>Cabut kartu</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Tutup</Button>
      <ErrorText error={error} />
    </form>
  );
}

export function IssueOneAction({ personId, reissue }: { personId: string; reissue: boolean }) {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col">
      <ConfirmButton
        label={reissue ? "Terbitkan ulang" : "Terbitkan"}
        disabled={pending}
        confirm={reissue ? "Terbitkan kartu baru? Kartu lama tidak berlaku lagi." : "Terbitkan kartu untuk orang ini?"}
        onConfirm={() => send("POST", "/security/access-cards/issue", { target: "PEOPLE", personIds: [personId], reissue })}
      />
      <ErrorText error={error} />
    </span>
  );
}

export function CardQr({ value, size = 160 }: { value: string; size?: number }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toString(value, { type: "svg", margin: 1, width: size, errorCorrectionLevel: "M" }).then(setSvg).catch(() => setSvg(null));
  }, [value, size]);
  if (!svg) return <div style={{ width: size, height: size }} className="rounded bg-muted" aria-hidden="true" />;
  return <div role="img" aria-label="Kode QR kartu akses" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function PrintButton() {
  return <Button type="button" size="sm" onClick={() => window.print()} className="print:hidden">Cetak</Button>;
}

export function ReportLostButton() {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col gap-1">
      <ConfirmButton label="Laporkan kartu hilang" disabled={pending} confirm="Kartu langsung dicabut dan tidak bisa dipakai lagi. Admin akan menerbitkan kartu pengganti. Lanjutkan?" onConfirm={() => send("POST", "/me/access-card/lost", {})} />
      <ErrorText error={error} />
    </span>
  );
}

// ───────────── Anomali ─────────────

export function ResolveAnomalyForm({ id }: { id: string }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  if (!open) return <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>Tandai selesai</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/access-anomalies/${id}/resolve`, { note: note.trim() }, () => setOpen(false)); }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Catatan tindak lanjut
        <input required minLength={3} value={note} onChange={(e) => setNote(e.target.value)} className="h-9 w-64 rounded-md border bg-background px-2 text-sm text-foreground" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>Simpan</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Tutup</Button>
      <ErrorText error={error} />
    </form>
  );
}

// ───────────── Pemindaian di pos (tablet) ─────────────

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => Detector;
  }
}

/** Kamera tablet membaca QR lewat BarcodeDetector bila ada; selain itu pemindai USB/ketik kode. */
function CameraReader({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const supported = typeof window !== "undefined" && !!window.BarcodeDetector;
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let stop = false;
    let last = "";
    let lastAt = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const det = new window.BarcodeDetector!({ formats: ["qr_code"] });
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          const v = found[0]?.rawValue;
          if (v && (v !== last || Date.now() - lastAt > 5000)) {
            last = v;
            lastAt = Date.now();
            onCode(v);
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch {
        setNote("Kamera tidak bisa dibuka. Izinkan akses kamera atau pakai pemindai/ketik kode.");
        setOn(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, onCode]);
  if (!supported) return <p className="text-xs text-muted-foreground">Peramban ini tidak bisa membaca QR dari kamera. Pakai pemindai USB atau ketik kode kartu.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button type="button" size="sm" variant="outline" onClick={() => { setNote(null); setOn(!on); }}>
          {on ? <><CameraOff className="size-4" aria-hidden="true" /> Matikan kamera</> : <><Camera className="size-4" aria-hidden="true" /> Pindai dengan kamera</>}
        </Button>
      </div>
      {on && <video ref={video} muted playsInline className="aspect-video w-full max-w-md rounded-lg bg-black object-cover" />}
      {note && <p role="alert" className="text-sm text-destructive">{note}</p>}
    </div>
  );
}

function ResultPanel({ r, onReviewed }: { r: ScanResult; onReviewed: (r: ScanResult) => void }) {
  const { pending, error, send } = useSend();
  const [note, setNote] = useState("");
  const granted = r.decision === "GRANTED" || r.review?.outcome === "ALLOWED";
  const tone = granted ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950" : r.decision === "CHECK" && !r.review ? "border-sky-600 bg-sky-50 dark:bg-sky-950" : "border-primary bg-accent";
  return (
    <div role="status" aria-live="assertive" className={`flex flex-col gap-3 rounded-2xl border-2 p-4 ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-2xl font-semibold">{r.review ? (r.review.outcome === "ALLOWED" ? "Diizinkan petugas" : "Ditolak petugas") : r.label}</p>
        <AccessDecisionBadge decision={r.decision} review={r.review} />
      </div>
      {r.person ? (
        <p className="text-lg">{r.person.name} <span className="text-sm text-muted-foreground">· {ACCESS_SUBJECT_KIND_LABELS[r.person.kind]}{r.person.unit ? ` · ${r.person.unit}` : ""}</span></p>
      ) : <p className="text-sm text-muted-foreground">Pemilik kartu tidak diketahui.</p>}
      {r.reason && <p className="text-sm">{r.reason}</p>}
      {r.duplicate && <p className="text-xs text-muted-foreground">Kartu yang sama baru saja dipindai; ini hasil pindaian sebelumnya.</p>}
      {r.permit && r.permit.status === "APPROVED" && (
        <p className="text-sm"><Link href="/security/exit-permits" className="font-medium text-primary underline">Buka Pelepasan siswa</Link> untuk melepas siswa ini (jam rencana {r.permit.plannedTime}).</p>
      )}
      {!granted && !r.review && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => e.preventDefault()}>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Catatan petugas
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. dicek dengan kartu pelajar" className="h-10 w-72 rounded-md border bg-background px-2 text-sm text-foreground" />
          </label>
          <Button type="button" size="sm" disabled={pending || note.trim().length < 3} onClick={() => send<ScanResult>("POST", `/security/access-events/${r.eventId}/decision`, { outcome: "ALLOWED", note: note.trim() }, onReviewed)}>Izinkan lewat</Button>
          <Button type="button" size="sm" variant="outline" disabled={pending || note.trim().length < 3} onClick={() => send<ScanResult>("POST", `/security/access-events/${r.eventId}/decision`, { outcome: "DENIED", note: note.trim() }, onReviewed)}>Tolak</Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function ScanStation({ points }: { points: AccessPointOption[] }) {
  const [pointId, setPointId] = useState(points[0]?.id ?? "");
  const point = points.find((p) => p.id === pointId);
  const [chosen, setDirection] = useState<"IN" | "OUT">("IN");
  // Titik satu arah memaksa arahnya; titik dua arah memakai pilihan petugas.
  const direction: "IN" | "OUT" = point && point.direction !== "BOTH" ? point.direction : chosen;
  const [code, setCode] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const pId = useId();
  const cId = useId();
  const submit = useCallback(
    (raw: string) => {
      const v = raw.trim();
      if (!v || !pointId) return;
      start(async () => {
        setError(null);
        const res = await apiSend<ScanResult>("POST", "/security/scan", { accessPointId: pointId, direction, code: v });
        if (!res.ok) {
          const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
          setResult(null);
          setError(fe ?? res.error.message);
        } else setResult(res.data);
        setCode("");
        input.current?.focus();
      });
    },
    [pointId, direction],
  );

  if (!points.length) return <p className="text-sm text-muted-foreground">Tidak ada titik akses di pos yang sedang Anda jaga. Pemindaian hanya saat Anda bertugas di pos yang ditautkan ke titik akses.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label htmlFor={pId} className="flex flex-col gap-1 text-sm">
          Titik akses
          <select id={pId} value={pointId} onChange={(e) => setPointId(e.target.value)} className={inputCls}>
            {points.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name} ({p.building.name})</option>)}
          </select>
        </label>
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="mb-1">Arah</legend>
          <div className="flex gap-2">
            {(["IN", "OUT"] as const).map((d) => (
              <Button key={d} type="button" size="lg" variant={direction === d ? "default" : "outline"} aria-pressed={direction === d} disabled={!!point && point.direction !== "BOTH" && point.direction !== d} onClick={() => setDirection(d)}>
                {ACCESS_DIRECTION_LABELS[d]}
              </Button>
            ))}
          </div>
        </fieldset>
      </div>
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); submit(code); }}>
        <label htmlFor={cId} className="flex items-center gap-1 text-sm"><Keyboard className="size-4" aria-hidden="true" /> Pindai kartu (pemindai USB) atau ketik kode</label>
        <div className="flex gap-2">
          <input id={cId} ref={input} autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH-…" className={`${inputCls} flex-1 font-mono uppercase`} />
          <Button type="submit" size="lg" disabled={pending || !code.trim()}>{pending ? "Memeriksa…" : "Periksa"}</Button>
        </div>
      </form>
      <CameraReader onCode={submit} />
      {error && <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
      {result && <ResultPanel key={result.eventId + (result.review?.outcome ?? "")} r={result} onReviewed={setResult} />}
      <ManualEntry pointId={pointId} direction={direction} />
    </div>
  );
}

/** Catat manual bila orang tidak membawa kartu (alasan wajib, tercatat atas nama petugas). */
function ManualEntry({ pointId, direction }: { pointId: string; direction: "IN" | "OUT" }) {
  const { pending, error, send } = useSend();
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<PersonPick[]>([]);
  const [person, setPerson] = useState<PersonPick | null>(null);
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const shown = person || q.trim().length < 2 ? [] : opts;
  useEffect(() => {
    if (person || q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const r = await apiGetClient<PersonPick[]>(`/security/access-events/person-options?q=${encodeURIComponent(q.trim())}`);
      setOpts(r.ok ? r.data : []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, person]);
  return (
    <details className="rounded-2xl border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">Catat manual (tanpa kartu)</summary>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!person) return;
          setDone(null);
          send("POST", "/security/access-events/manual", { accessPointId: pointId, direction, personId: person.personId, reason: reason.trim() }, () => {
            setDone(`${person.name} dicatat ${direction === "IN" ? "masuk" : "keluar"}.`);
            setPerson(null);
            setQ("");
            setReason("");
          });
        }}
      >
        {person ? (
          <p>{person.name} · {ACCESS_SUBJECT_KIND_LABELS[person.kind]}{person.unit ? ` · ${person.unit}` : ""} <Button type="button" size="sm" variant="ghost" onClick={() => setPerson(null)}>Ganti</Button></p>
        ) : (
          <label className="flex flex-col gap-1">
            Cari nama siswa atau pegawai
            <input value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} autoComplete="off" />
            {shown.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {shown.map((o) => (
                  <li key={o.personId}>
                    <button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => setPerson(o)}>
                      {o.name} <span className="text-muted-foreground">· {ACCESS_SUBJECT_KIND_LABELS[o.kind]}{o.unit ? ` · ${o.unit}` : ""}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </label>
        )}
        <label className="flex flex-col gap-1">
          Alasan
          <input required minLength={5} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. kartu tertinggal, sudah dicek wajahnya" className={inputCls} />
        </label>
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={pending || !person || reason.trim().length < 5}>Catat {direction === "IN" ? "masuk" : "keluar"}</Button>
          {done && <p role="status" className="text-muted-foreground">{done}</p>}
        </div>
        <ErrorText error={error} />
      </form>
    </details>
  );
}
