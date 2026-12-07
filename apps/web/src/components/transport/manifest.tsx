"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  NOT_BOARDED_REASON_LABELS,
  NOT_BOARDED_REASONS,
  RIDER_STATUS_LABELS,
  type NotBoardedReason,
  type RiderStatus,
  type RiderView,
  type TripDetail,
} from "@smart-school/contracts";
import { Button } from "@/components/ui/button";
import { apiSend } from "@/lib/api-client";
import { StatusPill, type Tone } from "@/components/services/bits";

type QueuedEvent = { tripId: string; riderId: string; kind: "BOARDED" | "ALIGHTED" | "NOT_BOARDED"; reason?: NotBoardedReason; handoverTo?: string; occurredAt: string; clientKey: string };
type Result = { clientKey: string; ok: boolean; status?: RiderStatus; error?: string };

const STORE = "elvara.boarding-queue.v1";
const TONE: Record<RiderStatus, Tone> = { SCHEDULED: "module", BOARDED: "warn", ALIGHTED: "ok", NOT_BOARDED: "bad", SKIPPED: "muted", REMOVED: "muted" };
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const hhmm = (iso: string | null) => (iso ? new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(iso)) : null);

function readQueue(): QueuedEvent[] {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "[]") as QueuedEvent[];
  } catch {
    return [];
  }
}
function writeQueue(q: QueuedEvent[]) {
  localStorage.setItem(STORE, JSON.stringify(q));
  window.dispatchEvent(new Event(STORE));
}
/** Antrean di localStorage sebagai sumber eksternal (juga sinkron antar-tab lewat event storage). */
function subscribe(cb: () => void) {
  window.addEventListener(STORE, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(STORE, cb);
    window.removeEventListener("storage", cb);
  };
}
const snapshot = () => localStorage.getItem(STORE) ?? "[]";
const serverSnapshot = () => "[]";

export function RiderStatusPill({ r }: { r: Pick<RiderView, "status" | "notBoardedReason"> }) {
  return <StatusPill tone={TONE[r.status]}>{RIDER_STATUS_LABELS[r.status]}{r.status === "NOT_BOARDED" && r.notBoardedReason ? `: ${NOT_BOARDED_REASON_LABELS[r.notBoardedReason].toLowerCase()}` : ""}</StatusPill>;
}

/**
 * Manifest pendamping (FR-40.3, FR-40.9): satu ketukan untuk naik/turun. Setiap ketukan disimpan dulu di perangkat
 * dengan waktu ketukan dan kunci unik, lalu dikirim; bila koneksi putus tetap di antrean "belum terkirim" dan dikirim
 * ulang otomatis. Server mengabaikan kunci yang sama, jadi kiriman ulang tidak menggandakan catatan.
 */
export function Manifest({ detail }: { detail: TripDetail }) {
  const router = useRouter();
  const tripId = detail.trip.id;
  const raw = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const queue = useMemo(() => {
    try {
      return (JSON.parse(raw) as QueuedEvent[]).filter((e) => e.tripId === tripId);
    } catch {
      return [];
    }
  }, [raw, tripId]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const busy = useRef(false);

  const flush = useCallback(async () => {
    if (busy.current) return;
    const mine = readQueue().filter((e) => e.tripId === tripId);
    if (!mine.length) return;
    busy.current = true;
    setSending(true);
    const batch = mine.slice(0, 100);
    const res = await apiSend<{ results: Result[] }>("POST", "/transport/boarding", { events: batch.map((e) => ({ riderId: e.riderId, kind: e.kind, reason: e.reason, handoverTo: e.handoverTo, occurredAt: e.occurredAt, clientKey: e.clientKey })) });
    busy.current = false;
    setSending(false);
    if (!res.ok) {
      if (res.status === 0) return setOffline(true);
      // Kiriman ditolak seluruhnya (mis. validasi): buang dari antrean agar tidak macet, tampilkan pesannya.
      const msg = res.error.message;
      setErrors((e) => Object.fromEntries([...Object.entries(e), ...batch.map((b) => [b.riderId, msg])]));
      writeQueue(readQueue().filter((e) => !batch.some((b) => b.clientKey === e.clientKey)));
      router.refresh();
      return;
    }
    setOffline(false);
    const done = new Set(res.data.results.map((r) => r.clientKey));
    const failed = res.data.results.filter((r) => !r.ok);
    setErrors((e) => {
      const next = { ...e };
      for (const b of batch) delete next[b.riderId];
      for (const f of failed) {
        const ev = batch.find((b) => b.clientKey === f.clientKey);
        if (ev) next[ev.riderId] = f.error ?? "Gagal dicatat.";
      }
      return next;
    });
    writeQueue(readQueue().filter((e) => !done.has(e.clientKey)));
    router.refresh();
  }, [router, tripId]);

  useEffect(() => {
    // Kirim sisa antrean (mis. dari sesi luring sebelumnya) segera setelah halaman terbuka.
    const first = setTimeout(() => void flush(), 0);
    const online = () => void flush();
    window.addEventListener("online", online);
    const t = setInterval(() => void flush(), 20_000);
    return () => {
      window.removeEventListener("online", online);
      clearTimeout(first);
      clearInterval(t);
    };
  }, [flush, tripId]);

  const tap = (r: RiderView, kind: QueuedEvent["kind"], extra: Partial<QueuedEvent> = {}) => {
    const ev: QueuedEvent = { tripId, riderId: r.id, kind, occurredAt: new Date().toISOString(), clientKey: newKey(), ...extra };
    writeQueue([...readQueue(), ev]);
    void flush();
  };

  /** Status tampil: status server, ditimpa ketukan yang belum terkirim. */
  const shown = (r: RiderView): { status: RiderStatus; pending: boolean; reason: NotBoardedReason | null } => {
    const last = [...queue].reverse().find((e) => e.riderId === r.id);
    return last ? { status: last.kind, pending: true, reason: last.reason ?? null } : { status: r.status, pending: false, reason: r.notBoardedReason };
  };

  const riders = detail.stops.flatMap((s) => s.riders);
  const count = (st: RiderStatus) => riders.filter((r) => shown(r).status === st).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 flex flex-col gap-2 rounded-2xl border bg-card/95 p-3 backdrop-blur">
        <p className="text-sm" aria-live="polite">
          Naik <strong>{count("BOARDED")}</strong> · Turun <strong>{count("ALIGHTED")}</strong> · Belum dicatat <strong>{count("SCHEDULED")}</strong> · Tidak naik/ikut <strong>{count("NOT_BOARDED") + count("SKIPPED")}</strong>
        </p>
        {queue.length > 0 && (
          <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/50 bg-accent px-3 py-2 text-sm">
            <strong>{queue.length} catatan belum terkirim</strong>
            <span className="text-muted-foreground">{offline ? "Koneksi terputus; dikirim otomatis saat tersambung." : sending ? "Mengirim…" : "Menunggu dikirim."}</span>
            <Button type="button" size="sm" variant="outline" disabled={sending} onClick={() => void flush()}>Kirim sekarang</Button>
          </p>
        )}
      </div>
      {detail.stops.map((s) => (
        <section key={s.stopId ?? "lain"} className="flex flex-col gap-2" aria-label={`Halte ${s.name}`}>
          <h2 className="flex flex-wrap items-baseline gap-2 font-semibold">
            {s.time && <span className="tabular-nums">{s.time}</span>}
            {s.name}
            <span className="text-sm font-normal text-muted-foreground">{s.landmark ? `${s.landmark} · ` : ""}{s.riders.length} siswa</span>
          </h2>
          {s.riders.length ? (
            <ul className="flex flex-col gap-2">
              {s.riders.map((r) => <RiderRow key={r.id} r={r} view={shown(r)} error={errors[r.id]} canOperate={detail.canOperate} direction={detail.trip.direction} onTap={tap} />)}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Tidak ada siswa di halte ini.</p>}
        </section>
      ))}
    </div>
  );
}

function RiderRow({ r, view, error, canOperate, direction, onTap }: { r: RiderView; view: { status: RiderStatus; pending: boolean; reason: NotBoardedReason | null }; error?: string; canOperate: boolean; direction: "MORNING" | "AFTERNOON"; onTap: (r: RiderView, kind: QueuedEvent["kind"], extra?: Partial<QueuedEvent>) => void }) {
  const [mode, setMode] = useState<"none" | "notBoarded" | "handover" | "correct">("none");
  const needHandover = r.handover && direction === "AFTERNOON";
  const st = view.status;
  return (
    <li className={`flex flex-col gap-2 rounded-2xl border bg-card p-3 ${st === "BOARDED" ? "border-primary" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="text-lg font-semibold">{r.student.fullName}</span>
          <span className="text-sm text-muted-foreground">{r.student.classGroup ?? "Rombel —"}{r.boardedAt ? ` · naik ${hhmm(r.boardedAt)}` : ""}{r.alightedAt ? ` · turun ${hhmm(r.alightedAt)}` : ""}{r.handoverTo ? ` · diserahkan ke ${r.handoverTo}` : ""}</span>
          {needHandover && <span className="text-sm font-medium text-primary">Wajib diserahkan ke penjemput berhak</span>}
          {r.note && <span className="text-sm">Catatan wali: {r.note}</span>}
          {r.flags.map((f) => <span key={f} className="text-sm font-medium">⚑ {f}</span>)}
          {r.changeReason && <span className="text-xs text-muted-foreground">Perubahan: {r.changeReason}</span>}
        </div>
        <span className="flex flex-col items-end gap-1">
          <RiderStatusPill r={{ status: st, notBoardedReason: view.reason }} />
          {view.pending && <span className="text-xs font-medium">Belum terkirim</span>}
        </span>
      </div>
      {canOperate && st !== "REMOVED" && (
        <div className="flex flex-wrap gap-2">
          {(st === "SCHEDULED" || st === "NOT_BOARDED" || st === "SKIPPED") && mode === "none" && (
            <>
              <Button type="button" className="h-12 min-w-28 flex-1 text-base" onClick={() => onTap(r, "BOARDED")}>Naik</Button>
              {st !== "NOT_BOARDED" && <Button type="button" variant="outline" className="h-12 flex-1 text-base" onClick={() => setMode("notBoarded")}>Tidak naik</Button>}
            </>
          )}
          {st === "BOARDED" && mode === "none" && (
            <Button type="button" className="h-12 min-w-28 flex-1 text-base" onClick={() => (needHandover ? setMode("handover") : onTap(r, "ALIGHTED"))}>Turun</Button>
          )}
          {mode === "none" && !view.pending && st !== "SCHEDULED" && <Button type="button" variant="ghost" className="h-12" onClick={() => setMode("correct")}>Koreksi</Button>}
        </div>
      )}
      {mode === "notBoarded" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Alasan tidak naik</legend>
          <div className="grid grid-cols-2 gap-2">
            {NOT_BOARDED_REASONS.filter((x) => x !== "EXIT_PERMIT").map((x) => (
              <Button key={x} type="button" variant="outline" className="h-12 text-base" onClick={() => { onTap(r, "NOT_BOARDED", { reason: x }); setMode("none"); }}>{NOT_BOARDED_REASON_LABELS[x]}</Button>
            ))}
          </div>
          <Button type="button" variant="ghost" onClick={() => setMode("none")}>Batal</Button>
        </fieldset>
      )}
      {mode === "handover" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Diserahkan kepada (penjemput berhak)</legend>
          {r.pickupOptions.length ? (
            <div className="flex flex-col gap-2">
              {r.pickupOptions.map((p) => <Button key={p} type="button" variant="outline" className="h-12 justify-start text-base" onClick={() => { onTap(r, "ALIGHTED", { handoverTo: p }); setMode("none"); }}>{p}</Button>)}
            </div>
          ) : <p className="text-sm">Tidak ada penjemput berhak terdaftar. Siswa tetap di kendaraan; ikuti SOP dan hubungi koordinator.</p>}
          <p className="text-xs text-muted-foreground">Bila penjemput tidak ada di daftar, siswa tetap di kendaraan.</p>
          <Button type="button" variant="ghost" onClick={() => setMode("none")}>Batal</Button>
        </fieldset>
      )}
      {mode === "correct" && <CorrectionForm r={r} onClose={() => setMode("none")} />}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </li>
  );
}

/** Koreksi status wajib alasan; tersimpan dengan nilai lama dan pelaku (FR-40.3). Hanya saat tersambung. */
function CorrectionForm({ r, onClose }: { r: RiderView; onClose: () => void }) {
  const router = useRouter();
  const [to, setTo] = useState<"SCHEDULED" | "BOARDED" | "ALIGHTED" | "NOT_BOARDED">(r.status === "BOARDED" ? "SCHEDULED" : "BOARDED");
  const [nb, setNb] = useState<NotBoardedReason>("ABSENT");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError(null);
        const res = await apiSend("POST", `/transport/riders/${r.id}/correct`, { toStatus: to, reason: reason.trim(), notBoardedReason: to === "NOT_BOARDED" ? nb : null, version: r.version });
        setPending(false);
        if (!res.ok) return setError(res.error.message);
        onClose();
        router.refresh();
      }}
    >
      <label className="flex flex-col gap-1 text-sm">Status benar
        <select value={to} onChange={(e) => setTo(e.target.value as typeof to)} className="h-11 rounded-lg border bg-background px-3 text-base">
          {(["SCHEDULED", "BOARDED", "ALIGHTED", "NOT_BOARDED"] as const).map((s) => <option key={s} value={s}>{RIDER_STATUS_LABELS[s]}</option>)}
        </select>
      </label>
      {to === "NOT_BOARDED" && (
        <label className="flex flex-col gap-1 text-sm">Alasan tidak naik
          <select value={nb} onChange={(e) => setNb(e.target.value as NotBoardedReason)} className="h-11 rounded-lg border bg-background px-3 text-base">
            {NOT_BOARDED_REASONS.map((x) => <option key={x} value={x}>{NOT_BOARDED_REASON_LABELS[x]}</option>)}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">Alasan koreksi
        <input required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="h-11 rounded-lg border bg-background px-3 text-base" />
      </label>
      <div className="flex gap-2">
        <Button type="submit" className="h-11" disabled={pending}>Simpan koreksi</Button>
        <Button type="button" variant="ghost" className="h-11" onClick={onClose}>Batal</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
