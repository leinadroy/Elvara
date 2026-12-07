"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import {
  EmployeeVehicleSchema,
  OwnVehicleSchema,
  ParkingAreaSchema,
  SECURITY_EXPORT_KINDS,
  SECURITY_EXPORT_LABELS,
  VEHICLE_CATEGORY_LABELS,
  VEHICLE_TYPE_LABELS,
  VEHICLE_TYPES,
  VehicleEntrySchema,
  type ApiError,
  type PlateLookupResult,
  type VehicleType,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { FormErrorSummary, SelectField, TextField, toOptions, useApiForm } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { apiGetClient, apiSend } from "@/lib/api-client";

type Post = { id: string; name: string };
export type AreaOpt = { id: string; name: string; buildingId: string; buildingName: string };

const inputCls = "h-11 w-full rounded-lg border bg-background px-3 text-base text-foreground";

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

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

function PostChoice({ posts, value, onChange }: { posts: Post[]; value: string; onChange: (v: string) => void }) {
  const id = useId();
  if (posts.length <= 1) return null;
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm">
      Pos
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
        {posts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );
}

/** Jenis kendaraan sebagai tombol besar (tablet). */
function TypeChoice({ value, onChange, name }: { value: string; onChange: (v: VehicleType) => void; name: string }) {
  return (
    <fieldset className="flex flex-col gap-1 text-sm sm:col-span-2">
      <legend className="mb-1 font-medium">Jenis kendaraan <span className="text-destructive">*</span></legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {VEHICLE_TYPES.map((t) => (
          <label key={t} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-base ${value === t ? "border-primary bg-accent" : ""}`}>
            <input type="radio" name={name} value={t} checked={value === t} onChange={() => onChange(t)} className="size-5 accent-primary" />
            {VEHICLE_TYPE_LABELS[t]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Isian kendaraan tamu di form check-in / datang langsung (FR-32.2). Nilai dikirim lewat onChange. */
export type VehicleDraft = { plate: string; type: string; driverName: string; parkingAreaId: string } | null;
export function VisitVehicleFields({ areas, buildingId, value, onChange, errors = {} }: { areas: AreaOpt[]; buildingId: string | null; value: VehicleDraft; onChange: (v: VehicleDraft) => void; errors?: Record<string, string[]> }) {
  const id = useId();
  const list = areas.filter((a) => !buildingId || a.buildingId === buildingId);
  const v = value;
  const err = (k: string) => errors[`vehicle.${k}`]?.[0];
  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      <label htmlFor={id} className="flex items-center gap-3 text-base">
        <input id={id} type="checkbox" checked={!!v} onChange={(e) => onChange(e.target.checked ? { plate: "", type: "", driverName: "", parkingAreaId: list[0]?.id ?? "" } : null)} className="size-6 accent-primary" />
        Tamu membawa kendaraan
      </label>
      {v && (
        <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span>Nomor polisi <span className="text-destructive">*</span></span>
            <input value={v.plate} onChange={(e) => onChange({ ...v, plate: e.target.value })} autoCapitalize="characters" maxLength={15} placeholder="B 1234 XYZ" className={`${inputCls} font-mono uppercase`} aria-invalid={err("plate") ? true : undefined} />
            {err("plate") && <span className="text-xs text-destructive">{err("plate")}</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Area parkir (opsional)
            <select value={v.parkingAreaId} onChange={(e) => onChange({ ...v, parkingAreaId: e.target.value })} className={inputCls}>
              <option value="">Tidak ditentukan</option>
              {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <TypeChoice name={`${id}-type`} value={v.type} onChange={(t) => onChange({ ...v, type: t })} />
          {err("type") && <span className="text-xs text-destructive sm:col-span-2">{err("type")}</span>}
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            Nama pengemudi (opsional)
            <input value={v.driverName} onChange={(e) => onChange({ ...v, driverName: e.target.value })} maxLength={120} className={inputCls} />
          </label>
        </div>
      )}
    </div>
  );
}

export const vehiclePayload = (v: VehicleDraft) => (v ? { plate: v.plate, type: v.type || undefined, driverName: v.driverName || null, parkingAreaId: v.parkingAreaId || null } : null);

// ───────────── Kendaraan masuk dan keluar (FR-32.2–32.5) ─────────────

export function VehicleEntryForm({ posts, areas }: { posts: Post[]; areas: AreaOpt[] }) {
  const router = useRouter();
  const form = useApiForm();
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
  const [plate, setPlate] = useState("");
  const [type, setType] = useState("");
  const [category, setCategory] = useState("GUEST");
  const [driver, setDriver] = useState("");
  const [area, setArea] = useState("");
  const [purpose, setPurpose] = useState("");
  const [look, setLook] = useState<PlateLookupResult | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    const p = plate.replace(/[^a-z0-9]/gi, "");
    if (p.length < 3) return;
    const t = setTimeout(async () => {
      const r = await apiGetClient<PlateLookupResult>(`/security/vehicles/lookup?plate=${encodeURIComponent(p)}`);
      setLook(r.ok ? r.data : null);
    }, 350);
    return () => clearTimeout(t);
  }, [plate]);
  if (!posts.length) return <p className="text-sm text-muted-foreground">Pencatatan kendaraan hanya saat Anda sedang bertugas.</p>;
  const e = form.fieldErrors;
  const reset = () => { setPlate(""); setType(""); setDriver(""); setPurpose(""); setLook(null); };
  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async (ev) => {
        ev.preventDefault();
        setDone(null);
        const values = { postId, plate, type: type || undefined, category, driverName: driver || null, parkingAreaId: area || null, purpose: purpose || null };
        const res = await form.run({ schema: VehicleEntrySchema, values, send: (v) => apiSend("POST", "/security/vehicles", v) });
        if (!res) return;
        setDone(`Kendaraan ${plate.toUpperCase()} dicatat masuk.`);
        reset();
        router.refresh();
      }}
    >
      <div className="sm:col-span-2"><FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} /></div>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span className="font-medium">Nomor polisi <span className="text-destructive">*</span></span>
        <input value={plate} onChange={(x) => { setPlate(x.target.value); if (x.target.value.replace(/[^a-z0-9]/gi, "").length < 3) setLook(null); }} autoCapitalize="characters" autoComplete="off" maxLength={15} placeholder="B 1234 XYZ" className={`${inputCls} font-mono text-lg uppercase`} aria-invalid={e.plate ? true : undefined} />
        {e.plate && <span className="text-xs text-destructive">{e.plate[0]}</span>}
      </label>
      {look?.employee && (
        <p role="status" className="rounded-lg border bg-accent p-3 text-sm text-accent-foreground sm:col-span-2">
          Kendaraan pegawai terdaftar: <span className="font-semibold">{look.employee.ownerName}</span> ({VEHICLE_TYPE_LABELS[look.employee.type]}). Tidak perlu dicatat.
        </p>
      )}
      {look?.schoolVehicle && (
        <p role="status" className="rounded-lg border bg-accent p-3 text-sm text-accent-foreground sm:col-span-2">
          Kendaraan antar-jemput sekolah: <span className="font-semibold">{look.schoolVehicle.label}</span> ({VEHICLE_TYPE_LABELS[look.schoolVehicle.type]}). Tidak perlu dicatat.
        </p>
      )}
      {look?.inside && !look.employee && <p role="status" className="rounded-lg border border-primary/50 bg-accent p-3 text-sm sm:col-span-2">Kendaraan ini masih tercatat di dalam. Catat keluar lebih dahulu.</p>}
      {look?.lastVisit && !look.employee && !look.inside && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm sm:col-span-2">
          Pernah datang {look.lastVisit.date}: {VEHICLE_TYPE_LABELS[look.lastVisit.type]}, {VEHICLE_CATEGORY_LABELS[look.lastVisit.category]}{look.lastVisit.driverName ? `, ${look.lastVisit.driverName}` : ""}.
          <button type="button" className="text-primary underline" onClick={() => { setType(look.lastVisit!.type); setCategory(look.lastVisit!.category); setDriver(look.lastVisit!.driverName ?? ""); }}>Pakai data ini</button>
        </p>
      )}
      <TypeChoice name="entry-type" value={type} onChange={setType} />
      {e.type && <span className="text-xs text-destructive sm:col-span-2">{e.type[0]}</span>}
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Kategori <span className="text-destructive">*</span></span>
        <select value={category} onChange={(x) => setCategory(x.target.value)} className={inputCls}>
          {toOptions(VEHICLE_CATEGORY_LABELS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Area parkir (opsional)
        <select value={area} onChange={(x) => setArea(x.target.value)} className={inputCls}>
          <option value="">Tidak ditentukan</option>
          {areas.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.buildingName})</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Nama pengemudi (opsional)
        <input value={driver} onChange={(x) => setDriver(x.target.value)} maxLength={120} className={inputCls} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Keperluan (opsional)
        <input value={purpose} onChange={(x) => setPurpose(x.target.value)} maxLength={200} placeholder="mis. kirim galon" className={inputCls} />
      </label>
      <PostChoice posts={posts} value={postId} onChange={setPostId} />
      <Button type="submit" size="lg" className="h-12 text-base sm:col-span-2" disabled={form.pending || !!look?.employee}>{form.pending ? "Mencatat…" : "Catat kendaraan masuk"}</Button>
      {done && <p role="status" className="text-sm sm:col-span-2">{done}</p>}
      <p className="text-xs text-muted-foreground sm:col-span-2">Kendaraan tamu yang check-in lewat halaman Tamu di pos dicatat di form tamu, sehingga tertaut ke kunjungannya.</p>
    </form>
  );
}

export function VehicleExitAction({ id, plate, posts }: { id: string; plate: string; posts: Post[] }) {
  const { pending, error, send } = useSend();
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
  if (!posts.length) return null;
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <PostChoice posts={posts} value={postId} onChange={setPostId} />
      <ConfirmButton label="Catat keluar" variant="default" size="lg" disabled={pending} confirm={`Catat ${plate} sudah keluar?`} confirmLabel="Ya, keluar" onConfirm={() => send("POST", `/security/vehicles/${id}/exit`, { postId })} />
      <ErrorText error={error} />
    </div>
  );
}

// ───────────── Admin: area parkir dan kendaraan pegawai ─────────────

export function ParkingAreaForm({ buildings }: { buildings: { value: string; label: string }[] }) {
  return (
    <InlineForm
      path="/security/parking-areas"
      schema={ParkingAreaSchema}
      submitLabel="Tambah area"
      className="grid gap-3 sm:grid-cols-3"
      transform={(v) => ({ ...v, capacity: v.capacity ? Number(v.capacity) : null })}
      fields={(e) => (
        <>
          <SelectField name="buildingId" label="Gedung" required placeholder="Pilih gedung" options={buildings} errors={e} />
          <TextField name="name" label="Nama area" required placeholder="mis. Parkir tamu depan" errors={e} />
          <TextField name="capacity" label="Kapasitas (opsional)" type="number" inputMode="numeric" errors={e} description="Angka terisi di beranda berlabel perkiraan." />
        </>
      )}
    />
  );
}

export function AreaToggle({ id, name, isActive }: { id: string; name: string; isActive: boolean }) {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col">
      <ConfirmButton label={isActive ? "Nonaktifkan" : "Aktifkan"} disabled={pending} confirm={isActive ? `Nonaktifkan ${name}? Petugas tidak dapat memilihnya lagi.` : `Aktifkan ${name}?`} onConfirm={() => send("PUT", `/security/parking-areas/${id}`, { isActive: !isActive })} />
      <ErrorText error={error} />
    </span>
  );
}

export function OwnVehicleForm() {
  return (
    <InlineForm
      path="/vehicles/mine"
      schema={OwnVehicleSchema}
      submitLabel="Daftarkan kendaraan"
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <TextField name="plate" label="Nomor polisi" required placeholder="B 1234 XYZ" errors={e} />
          <SelectField name="type" label="Jenis" required placeholder="Pilih jenis" options={toOptions(VEHICLE_TYPE_LABELS)} errors={e} />
        </>
      )}
    />
  );
}

export function EmployeeVehicleForm({ employees }: { employees: { value: string; label: string }[] }) {
  return (
    <InlineForm
      path="/security/employee-vehicles"
      schema={EmployeeVehicleSchema}
      submitLabel="Daftarkan"
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="employeeId" label="Pegawai" required placeholder="Pilih pegawai" options={employees} errors={e} />
          <TextField name="plate" label="Nomor polisi" required placeholder="B 1234 XYZ" errors={e} />
          <SelectField name="type" label="Jenis" required placeholder="Pilih jenis" options={toOptions(VEHICLE_TYPE_LABELS)} errors={e} />
        </>
      )}
    />
  );
}

export function RemoveVehicleButton({ id, plate }: { id: string; plate: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col">
      <ConfirmButton label="Hapus" disabled={pending} confirm={`Hapus ${plate} dari daftar kendaraan pegawai?`} confirmLabel="Ya, hapus" onConfirm={() => send("DELETE", `/vehicles/${id}`, undefined)} />
      <ErrorText error={error} />
    </span>
  );
}

// ───────────── Ekspor laporan (FR-33.5) ─────────────

export function SecurityExportForm({ from, to, buildingId }: { from: string; to: string; buildingId: string | null }) {
  const [kind, setKind] = useState<string>(SECURITY_EXPORT_KINDS[0]);
  const [identity, setIdentity] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const ids = { kind: useId(), identity: useId(), reason: useId() };
  async function run() {
    setError(null);
    setDone(null);
    setPending(true);
    try {
      const res = await fetch("/api/v1/security/reports/export", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, from, to, buildingId, includeIdentity: identity, reason: identity ? reason.trim() : null }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => null)) as ApiError | null;
        const fe = b?.fieldErrors ? Object.values(b.fieldErrors).flat()[0] : null;
        return setError(b ? `${b.message}${fe ? ` ${fe}` : ""}` : "Ekspor gagal.");
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "keamanan.csv";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      setDone(`${name} diunduh dan tercatat di log audit.`);
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void run(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={ids.kind} className="flex flex-col gap-1 text-sm font-medium">Data
          <select id={ids.kind} value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
            {SECURITY_EXPORT_KINDS.map((k) => <option key={k} value={k}>{SECURITY_EXPORT_LABELS[k]}</option>)}
          </select>
        </label>
        <label htmlFor={ids.identity} className="flex items-center gap-3 self-end text-sm">
          <input id={ids.identity} type="checkbox" checked={identity} onChange={(e) => setIdentity(e.target.checked)} className="size-5 accent-primary" />
          Sertakan identitas (nama, nomor polisi, judul insiden)
        </label>
      </div>
      {identity && (
        <label htmlFor={ids.reason} className="flex flex-col gap-1 text-sm font-medium">Alasan menyertakan identitas <span className="text-xs font-normal text-muted-foreground">Wajib, minimal 10 karakter. Tercatat di log audit.</span>
          <input id={ids.reason} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={inputCls} />
        </label>
      )}
      <Button type="submit" variant="outline" disabled={pending} className="self-start">{pending ? "Menyiapkan…" : "Unduh CSV"}</Button>
      <ErrorText error={error} />
      {done && <p role="status" className="text-sm">{done}</p>}
      <p className="text-xs text-muted-foreground">Tanpa centang, nama tamu, siswa, penjemput, pengemudi, dan nomor polisi disamarkan. Insiden bertanda rujukan keselamatan siswa hanya memuat nomor, tanggal, dan kategori.</p>
    </form>
  );
}
