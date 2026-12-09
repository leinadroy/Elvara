"use client";

import { useState } from "react";
import {
  DIRECTION_LABELS,
  ENROLLMENT_DIRECTIONS,
  RouteStaffSchema,
  SchoolVehicleSchema,
  STOP_PROPOSAL_MAX_PENDING,
  StopProposalSchema,
  TRIP_DIRECTION_LABELS,
  TRIP_DIRECTIONS,
  TransportRouteSchema,
  TransportStopSchema,
  VEHICLE_TYPE_LABELS,
  WEEKDAY_LABELS,
  type EnrollmentDirection,
  type SchoolVehicleView,
  type StopProposalView,
  type TransportEnrollmentView,
  type TransportOptions,
  type TransportRouteView,
  type TransportStopView,
  type TripDetail,
  type TripDirection,
} from "@smart-school/contracts";
import { useSend } from "@/components/canteen/canteen-forms";
import { CheckboxField, SelectField, TextField, toOptions } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { rupiah } from "@/components/services/bits";
import { Button } from "@/components/ui/button";
import { apiGetClient } from "@/lib/api-client";

const inputCls = "h-11 w-full rounded-lg border bg-background px-3 text-base text-foreground";

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

function Toggle({ label, children }: { label: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>{label}</Button>;
  return <div className="w-full rounded-lg border p-3">{children(() => setOpen(false))}</div>;
}

// ───────────── Perjalanan ─────────────

/** Berangkat, terlambat, selesai (FR-40.6). */
export function TripControls({ detail }: { detail: TripDetail }) {
  const { pending, error, send } = useSend();
  const [delay, setDelay] = useState(false);
  const [minutes, setMinutes] = useState("15");
  const t = detail.trip;
  if (!detail.canOperate || t.status === "COMPLETED" || t.status === "CANCELLED") return null;
  const go = (action: string, extra: Record<string, unknown> = {}) => send("POST", `/transport/trips/${t.id}/progress`, { action, version: t.version, ...extra }, () => setDelay(false));
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-2">
        <Button type="button" variant={t.status === "SCHEDULED" ? "default" : "outline"} className="h-12 text-base" disabled={pending || t.status !== "SCHEDULED"} onClick={() => go("DEPART")}>Berangkat</Button>
        <Button type="button" variant="outline" className="h-12 text-base" disabled={pending} onClick={() => setDelay((v) => !v)}>Terlambat</Button>
        <Button type="button" variant={t.status === "DEPARTED" ? "default" : "outline"} className="h-12 text-base" disabled={pending} onClick={() => go("COMPLETE")}>Selesai</Button>
      </div>
      {delay && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); go("DELAY", { delayMinutes: Number(minutes) }); }}>
          <label className="flex flex-col gap-1 text-sm">Perkiraan terlambat (menit)
            <select value={minutes} onChange={(e) => setMinutes(e.target.value)} className={`${inputCls} w-40`}>
              {[5, 10, 15, 20, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} menit</option>)}
            </select>
          </label>
          <Button type="submit" className="h-11" disabled={pending}>Kirim ke wali</Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** Koordinator: ganti kendaraan/pengemudi/pendamping, batalkan perjalanan, tambah siswa (FR-40.2). */
export function TripManage({ detail }: { detail: TripDetail }) {
  const t = detail.trip;
  const opts = detail.options;
  const { pending, error, send } = useSend();
  const [vehicleId, setVehicleId] = useState(t.vehicle?.id ?? "");
  const [escortId, setEscortId] = useState(t.escort?.id ?? "");
  const [driver, setDriver] = useState(t.driverName ?? "");
  const [driverId, setDriverId] = useState(t.driverEmployee?.id ?? "");
  const [cancel, setCancel] = useState("");
  if (!detail.canManage || !opts || t.status === "COMPLETED" || t.status === "CANCELLED") return null;
  return (
    <div className="flex flex-col gap-4">
      <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); send("PUT", `/transport/trips/${t.id}`, { vehicleId: vehicleId || null, escortEmployeeId: escortId || null, driverEmployeeId: driverId || null, driverName: driver.trim() || null, version: t.version }); }}>
        <label className="flex flex-col gap-1 text-sm">Kendaraan
          <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className={inputCls}>
            <option value="">Belum ditentukan</option>
            {opts.vehicles.map((v) => <option key={v.id} value={v.id} disabled={!v.fit}>{v.label}{v.fit ? "" : " (tidak layak)"}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Pendamping
          <select value={escortId} onChange={(e) => setEscortId(e.target.value)} className={inputCls}>
            <option value="">Tanpa pendamping</option>
            {opts.escorts.map((x) => <option key={x.id} value={x.id}>{x.fullName}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Pengemudi (pegawai berakun)
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={inputCls}>
            <option value="">Bukan pegawai / tanpa akun</option>
            {opts.escorts.map((x) => <option key={x.id} value={x.id}>{x.fullName}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Nama pengemudi
          <input value={driver} onChange={(e) => setDriver(e.target.value)} maxLength={80} placeholder={driverId ? "Kosongkan untuk memakai nama pegawai" : undefined} className={inputCls} />
        </label>
        <div className="flex items-end"><Button type="submit" className="h-11" disabled={pending}>Simpan perjalanan</Button></div>
      </form>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", `/transport/trips/${t.id}/cancel`, { reason: cancel.trim(), version: t.version }, () => setCancel("")); }}>
        <label className="flex flex-col gap-1 text-sm">Batalkan perjalanan (wali siswa diberi tahu)
          <input required minLength={3} maxLength={300} value={cancel} onChange={(e) => setCancel(e.target.value)} placeholder="Alasan pembatalan" className={`${inputCls} w-80 max-w-full`} />
        </label>
        <Button type="submit" variant="outline" className="h-11" disabled={pending}>Batalkan perjalanan</Button>
      </form>
      <AddRider tripId={t.id} stops={detail.stops.filter((s) => s.stopId).map((s) => ({ id: s.stopId!, name: s.name }))} />
      <ErrorText error={error} />
    </div>
  );
}

function AddRider({ tripId, stops }: { tripId: string; stops: { id: string; name: string }[] }) {
  const { pending, error, send } = useSend();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; fullName: string; classGroup: string | null }[] | null>(null);
  const [studentId, setStudentId] = useState("");
  const [stopId, setStopId] = useState(stops[0]?.id ?? "");
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <h3 className="text-sm font-semibold">Tambah siswa ke manifest</h3>
      <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await apiGetClient<typeof found>(`/transport/students?q=${encodeURIComponent(q)}`); setFound(r.ok ? r.data : []); }}>
        <label className="flex flex-col gap-1 text-sm">Cari nama atau NIS
          <input value={q} onChange={(e) => setQ(e.target.value)} minLength={2} className={`${inputCls} w-64`} />
        </label>
        <Button type="submit" variant="outline" className="h-11">Cari</Button>
      </form>
      {found && (found.length ? (
        <form className="grid gap-2 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); send("POST", `/transport/trips/${tripId}/riders`, { studentId, stopId: stopId || null, reason: reason.trim() }, () => { setFound(null); setReason(""); setStudentId(""); }); }}>
          <label className="flex flex-col gap-1 text-sm">Siswa
            <select required value={studentId} onChange={(e) => setStudentId(e.target.value)} className={inputCls}>
              <option value="">Pilih</option>
              {found.map((s) => <option key={s.id} value={s.id}>{s.fullName}{s.classGroup ? ` · ${s.classGroup}` : ""}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Halte
            <select value={stopId} onChange={(e) => setStopId(e.target.value)} className={inputCls}>{stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Alasan
            <input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          </label>
          <div className="flex items-end"><Button type="submit" className="h-11" disabled={pending}>Tambahkan</Button></div>
        </form>
      ) : <p className="text-sm text-muted-foreground">Tidak ada siswa aktif yang cocok.</p>)}
      <ErrorText error={error} />
    </div>
  );
}

export function RemoveRider({ riderId, version, name }: { riderId: string; version: number; name: string }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <Button type="button" variant="ghost" className="h-11" onClick={() => setOpen(true)}>Hapus dari manifest</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", `/transport/riders/${riderId}/remove`, { reason: reason.trim(), version }, () => setOpen(false)); }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">Alasan menghapus {name}
        <input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-64 rounded-md border bg-background px-2 text-sm text-foreground" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>Hapus</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Tutup</Button>
      <ErrorText error={error} />
    </form>
  );
}

// ───────────── Data master ─────────────

export function VehicleForm({ v, assets, onDone }: { v?: SchoolVehicleView; assets: { id: string; label: string }[]; onDone?: () => void }) {
  return (
    <InlineForm
      method={v ? "PUT" : "POST"}
      path={v ? `/transport/vehicles/${v.id}` : "/transport/vehicles"}
      schema={SchoolVehicleSchema}
      submitLabel={v ? "Simpan kendaraan" : "Tambah kendaraan"}
      booleans={["outOfService", "isActive"]}
      resetOnSuccess={!v}
      cancelable={!!v || undefined}
      onCancel={onDone}
      onSuccess={() => onDone?.()}
      transform={(x) => ({ ...x, seatCapacity: x.seatCapacity === null ? undefined : Number(x.seatCapacity) })}
      fields={(errors) => (
        <>
          <TextField name="label" label="Nama kendaraan" required errors={errors} defaultValue={v?.label} placeholder="Bus 1" />
          <TextField name="plate" label="Nomor polisi" required errors={errors} defaultValue={v?.plate} placeholder="B 1234 XYZ" />
          <SelectField name="type" label="Jenis" required errors={errors} defaultValue={v?.type ?? "OTHER"} options={toOptions(VEHICLE_TYPE_LABELS)} />
          <TextField name="seatCapacity" label="Kapasitas kursi siswa" required inputMode="numeric" errors={errors} defaultValue={v?.seatCapacity} />
          <SelectField name="assetId" label="Aset terkait (opsional)" errors={errors} defaultValue={v?.asset?.id} options={assets.map((a) => ({ value: a.id, label: a.label }))} placeholder="Tidak ada" />
          <TextField name="serviceNote" label="Catatan layak/servis" errors={errors} defaultValue={v?.serviceNote} />
          <CheckboxField name="outOfService" label="Tidak layak dipakai" defaultChecked={v?.outOfService} />
          <CheckboxField name="isActive" label="Aktif" defaultChecked={v?.isActive ?? true} />
        </>
      )}
    />
  );
}

export function EditVehicle({ v, assets }: { v: SchoolVehicleView; assets: { id: string; label: string }[] }) {
  return <Toggle label="Ubah">{(close) => <VehicleForm v={v} assets={assets} onDone={close} />}</Toggle>;
}

export function StopForm({ s, onDone }: { s?: TransportStopView; onDone?: () => void }) {
  return (
    <InlineForm
      method={s ? "PUT" : "POST"}
      path={s ? `/transport/stops/${s.id}` : "/transport/stops"}
      schema={TransportStopSchema}
      submitLabel={s ? "Simpan halte" : "Tambah halte"}
      booleans={["isActive"]}
      resetOnSuccess={!s}
      cancelable={!!s || undefined}
      onCancel={onDone}
      onSuccess={() => onDone?.()}
      className="grid gap-3 sm:grid-cols-3"
      fields={(errors) => (
        <>
          <TextField name="name" label="Nama halte" required errors={errors} defaultValue={s?.name} placeholder="Jl. Melati depan minimarket" />
          <TextField name="landmark" label="Penanda" errors={errors} defaultValue={s?.landmark} />
          <CheckboxField name="isActive" label="Aktif" defaultChecked={s?.isActive ?? true} />
        </>
      )}
    />
  );
}

export function EditStop({ s }: { s: TransportStopView }) {
  return <Toggle label="Ubah">{(close) => <StopForm s={s} onDone={close} />}</Toggle>;
}

export function RouteForm({ r, vehicles, employees = [], onDone }: { r?: TransportRouteView; vehicles: { id: string; label: string }[]; employees?: { id: string; fullName: string }[]; onDone?: () => void }) {
  return (
    <InlineForm
      method={r ? "PUT" : "POST"}
      path={r ? `/transport/routes/${r.id}` : "/transport/routes"}
      schema={TransportRouteSchema}
      submitLabel={r ? "Simpan rute" : "Tambah rute"}
      booleans={["isActive"]}
      resetOnSuccess={!r}
      cancelable={!!r || undefined}
      onCancel={onDone}
      onSuccess={() => onDone?.()}
      fields={(errors) => (
        <>
          <TextField name="code" label="Kode" required errors={errors} defaultValue={r?.code} placeholder="R1" />
          <TextField name="name" label="Nama rute" required errors={errors} defaultValue={r?.name} />
          <SelectField name="defaultVehicleId" label="Kendaraan bawaan" errors={errors} defaultValue={r?.defaultVehicle?.id} options={vehicles.map((v) => ({ value: v.id, label: v.label }))} placeholder="Belum ada" />
          <SelectField name="driverEmployeeId" label="Pengemudi pegawai (berakun)" errors={errors} defaultValue={r?.driverEmployee?.id} options={employees.map((e) => ({ value: e.id, label: e.fullName }))} placeholder="Bukan pegawai / tanpa akun" />
          <TextField name="driverName" label="Nama pengemudi" errors={errors} defaultValue={r?.driverName} />
          <TextField name="driverPhone" label="Telepon pengemudi" type="tel" errors={errors} defaultValue={r?.driverPhone} />
          <TextField name="feeRoundTrip" label="Tarif bulanan pulang-pergi (Rp)" type="number" inputMode="numeric" errors={errors} defaultValue={r?.feeRoundTrip ?? undefined} description="Kosongkan bila rute belum ditagih." />
          <TextField name="feeOneWay" label="Tarif bulanan satu arah (Rp)" type="number" inputMode="numeric" errors={errors} defaultValue={r?.feeOneWay ?? undefined} description="Untuk peserta pagi saja atau pulang saja." />
          <CheckboxField name="isActive" label="Aktif" defaultChecked={r?.isActive ?? true} />
        </>
      )}
    />
  );
}

export function EditRoute({ r, vehicles, employees }: { r: TransportRouteView; vehicles: { id: string; label: string }[]; employees?: { id: string; fullName: string }[] }) {
  return <Toggle label="Ubah rute">{(close) => <RouteForm r={r} vehicles={vehicles} employees={employees} onDone={close} />}</Toggle>;
}

type Row = { stopId: string; morningTime: string; afternoonTime: string };

/** Versi baru urutan halte dengan perkiraan waktu, berlaku mulai tanggal tertentu (FR-38.4). */
export function RouteVersionEditor({ routeId, stops, initial, today }: { routeId: string; stops: TransportStopView[]; initial: Row[]; today: string }) {
  const { pending, error, send } = useSend();
  const [rows, setRows] = useState<Row[]>(initial.length ? initial : [{ stopId: "", morningTime: "06:30", afternoonTime: "14:30" }]);
  const [from, setFrom] = useState(today);
  const [done, setDone] = useState(false);
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => setRows((rs) => { const n = [...rs]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x!); return n; });
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setDone(false); send("POST", `/transport/routes/${routeId}/versions`, { effectiveFrom: from, stops: rows.filter((r) => r.stopId) }, () => setDone(true)); }}>
      <ol className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={i} className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[2rem_1fr_8rem_8rem_auto]">
            <span className="text-sm font-semibold tabular-nums">{i + 1}.</span>
            <label className="flex flex-col gap-1 text-xs">Halte
              <select value={r.stopId} onChange={(e) => set(i, { stopId: e.target.value })} className={inputCls}>
                <option value="">Pilih halte</option>
                {stops.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">Pagi<input type="time" value={r.morningTime} onChange={(e) => set(i, { morningTime: e.target.value })} className={inputCls} /></label>
            <label className="flex flex-col gap-1 text-xs">Pulang<input type="time" value={r.afternoonTime} onChange={(e) => set(i, { afternoonTime: e.target.value })} className={inputCls} /></label>
            <span className="flex gap-1">
              <Button type="button" size="sm" variant="ghost" disabled={i === 0} aria-label={`Naikkan halte ${i + 1}`} onClick={() => move(i, -1)}>↑</Button>
              <Button type="button" size="sm" variant="ghost" disabled={i === rows.length - 1} aria-label={`Turunkan halte ${i + 1}`} onClick={() => move(i, 1)}>↓</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`Hapus halte ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Hapus</Button>
            </span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, { stopId: "", morningTime: rs.at(-1)?.morningTime ?? "06:30", afternoonTime: rs.at(-1)?.afternoonTime ?? "14:30" }])}>Tambah halte</Button>
        <label className="flex flex-col gap-1 text-sm">Berlaku mulai<input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} w-44`} /></label>
        <Button type="submit" className="h-11" disabled={pending}>Terbitkan versi</Button>
        {done && <span role="status" className="text-sm text-muted-foreground">Versi baru tersimpan.</span>}
      </div>
      <p className="text-xs text-muted-foreground">Perjalanan yang sudah dibuat tidak berubah. Urutan pagi mengikuti daftar; perjalanan pulang diurutkan menurut jam pulang.</p>
      <ErrorText error={error} />
    </form>
  );
}

export function StaffAssign({ routeId, employees, today }: { routeId: string; employees: { id: string; fullName: string }[]; today: string }) {
  return (
    <InlineForm
      path={`/transport/routes/${routeId}/staff`}
      schema={RouteStaffSchema}
      submitLabel="Tugaskan pendamping"
      className="grid gap-3 sm:grid-cols-3"
      fields={(errors) => (
        <>
          <SelectField name="employeeId" label="Pegawai" required errors={errors} options={employees.map((e) => ({ value: e.id, label: e.fullName }))} placeholder="Pilih pegawai" />
          <TextField name="validFrom" label="Mulai" type="date" required errors={errors} defaultValue={today} />
          <TextField name="validUntil" label="Sampai (opsional)" type="date" errors={errors} />
        </>
      )}
    />
  );
}

export function EndStaff({ id, today }: { id: string; today: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="flex flex-col gap-1">
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => send("POST", `/transport/staff/${id}/end`, { validUntil: today })}>Akhiri hari ini</Button>
      <ErrorText error={error} />
    </span>
  );
}

// ───────────── Pendaftaran ─────────────

export function EnrollmentDecision({ e }: { e: TransportEnrollmentView }) {
  const { pending, error, send } = useSend();
  const [reject, setReject] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => send("POST", `/transport/enrollments/${e.id}/decision`, { accept: true, version: e.version })}>{e.status === "WAITLISTED" ? "Coba setujui" : "Setujui"}</Button>
        {!reject && <Button type="button" size="sm" variant="outline" onClick={() => setReject(true)}>Tolak</Button>}
      </div>
      {reject && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); send("POST", `/transport/enrollments/${e.id}/decision`, { accept: false, note: note.trim(), version: e.version }, () => setReject(false)); }}>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Alasan (dikirim ke wali)
            <input required minLength={3} value={note} onChange={(x) => setNote(x.target.value)} className="h-9 w-64 rounded-md border bg-background px-2 text-sm text-foreground" />
          </label>
          <Button type="submit" size="sm" disabled={pending}>Tolak pendaftaran</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setReject(false)}>Tutup</Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function HandoverToggle({ e }: { e: TransportEnrollmentView }) {
  const { pending, error, send } = useSend();
  return (
    <span className="flex flex-col gap-1">
      <Button type="button" size="sm" variant={e.handover ? "default" : "outline"} aria-pressed={e.handover} disabled={pending} onClick={() => send("PUT", `/transport/enrollments/${e.id}/handover`, { handover: !e.handover, version: e.version })}>
        {e.handover ? "Wajib diserahkan · ubah" : "Tandai wajib diserahkan"}
      </Button>
      <ErrorText error={error} />
    </span>
  );
}

/** Wali/koordinator menghentikan pendaftaran (tanggal akhir) atau membatalkan pengajuan. */
export function EndEnrollment({ e, today }: { e: TransportEnrollmentView; today: string }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [end, setEnd] = useState(today);
  const accepted = e.status === "ACCEPTED";
  if (!open) return <Button type="button" size="sm" variant="ghost" onClick={() => (accepted ? setOpen(true) : send("POST", `/transport/enrollments/${e.id}/end`, { endDate: today, version: e.version }))} disabled={pending}>{accepted ? "Hentikan" : "Batalkan pengajuan"}</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); send("POST", `/transport/enrollments/${e.id}/end`, { endDate: end, version: e.version }, () => setOpen(false)); }}>
      <label className="flex flex-col gap-1 text-sm">Ikut terakhir pada<input type="date" value={end} onChange={(x) => setEnd(x.target.value)} className={`${inputCls} w-44`} /></label>
      <Button type="submit" size="sm" disabled={pending}>Hentikan</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Tutup</Button>
      <ErrorText error={error} />
    </form>
  );
}

/** Pendaftaran atau pengajuan pindah oleh wali (FR-39.1, FR-39.3). */
export function ApplyForm({ studentId, options, today, replaces }: { studentId: string; options: TransportOptions; today: string; replaces?: TransportEnrollmentView }) {
  const { pending, error, send } = useSend();
  const [routeId, setRouteId] = useState(replaces?.route.id ?? options.routes[0]?.id ?? "");
  const [direction, setDirection] = useState<EnrollmentDirection>(replaces?.direction ?? "BOTH");
  const [pickup, setPickup] = useState(replaces?.pickupStop?.id ?? "");
  const [dropoff, setDropoff] = useState(replaces?.dropoffStop?.id ?? "");
  const [days, setDays] = useState<number[]>(replaces?.weekdays ?? [1, 2, 3, 4, 5]);
  const [start, setStart] = useState(today);
  const [note, setNote] = useState(replaces?.note ?? "");
  const [done, setDone] = useState(false);
  if (!options.routes.length) return <p className="text-sm text-muted-foreground">Belum ada rute antar-jemput yang dibuka.</p>;
  const route = options.routes.find((r) => r.id === routeId) ?? options.routes[0]!;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setDone(false);
        send("POST", "/transport/enrollments", { studentId, routeId: route.id, direction, pickupStopId: direction === "AFTERNOON" ? null : pickup || null, dropoffStopId: direction === "MORNING" ? null : dropoff || null, weekdays: days, startDate: start, note: note.trim() || null, replacesId: replaces?.id ?? null }, () => setDone(true));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">Rute
          <select value={route.id} onChange={(e) => { setRouteId(e.target.value); setPickup(""); setDropoff(""); }} className={inputCls}>
            {options.routes.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}{r.seatsLeft !== null ? ` (${r.seatsLeft} kursi tersisa)` : ""}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Arah
          <select value={direction} onChange={(e) => setDirection(e.target.value as EnrollmentDirection)} className={inputCls}>
            {ENROLLMENT_DIRECTIONS.map((d) => <option key={d} value={d}>{DIRECTION_LABELS[d]}</option>)}
          </select>
        </label>
        {(() => {
          const fee = direction === "BOTH" ? route.feeRoundTrip : route.feeOneWay;
          return (
            <p className="text-sm text-muted-foreground sm:col-span-2" aria-live="polite">
              {fee ? <>Tarif <strong className="text-foreground">{rupiah(fee)}</strong> per bulan, ditagih penuh bila anak ikut minimal satu hari sekolah di bulan itu.</> : "Tarif rute ini belum ditetapkan; tanyakan ke koordinator antar-jemput."}
            </p>
          );
        })()}
        {direction !== "AFTERNOON" && (
          <label className="flex flex-col gap-1 text-sm">Halte naik (pagi)
            <select required value={pickup} onChange={(e) => setPickup(e.target.value)} className={inputCls}>
              <option value="">Pilih halte</option>
              {route.stops.map((s) => <option key={s.stopId} value={s.stopId}>{s.name} · ±{s.morningTime}</option>)}
            </select>
          </label>
        )}
        {direction !== "MORNING" && (
          <label className="flex flex-col gap-1 text-sm">Halte turun (pulang)
            <select required value={dropoff} onChange={(e) => setDropoff(e.target.value)} className={inputCls}>
              <option value="">Pilih halte</option>
              {route.stops.map((s) => <option key={s.stopId} value={s.stopId}>{s.name} · ±{s.afternoonTime}</option>)}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm">Mulai tanggal<input type="date" min={today} value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></label>
        <label className="flex flex-col gap-1 text-sm">Catatan untuk pendamping (opsional)<input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></label>
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">Hari</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6].map((d) => (
            <label key={d} className="flex min-h-11 items-center gap-2 rounded-lg border px-3">
              <input type="checkbox" checked={days.includes(d)} onChange={(e) => setDays((x) => (e.target.checked ? [...x, d].sort((a, b) => a - b) : x.filter((y) => y !== d)))} className="size-5 accent-primary" />
              {WEEKDAY_LABELS[d]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="h-11" disabled={pending || !days.length}>{replaces ? "Ajukan pindah" : "Daftarkan"}</Button>
        {done && <span role="status" className="text-sm">Pengajuan terkirim. Koordinator memutuskan; Anda mendapat notifikasi.</span>}
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function ChangeRequest({ studentId, options, today, current }: { studentId: string; options: TransportOptions; today: string; current: TransportEnrollmentView }) {
  return <Toggle label="Ajukan pindah rute/halte">{() => <ApplyForm studentId={studentId} options={options} today={today} replaces={current} />}</Toggle>;
}

/** Tidak ikut untuk tanggal dan arah tertentu, sebelum batas (FR-39.4). */
export function SkipForm({ studentId, today }: { studentId: string; today: string }) {
  const { pending, error, send } = useSend();
  const [date, setDate] = useState(today);
  const [dir, setDir] = useState<TripDirection>("MORNING");
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", "/transport/skips", { studentId, date, direction: dir }); }}>
      <label className="flex flex-col gap-1 text-sm">Tanggal<input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={`${inputCls} w-44`} /></label>
      <label className="flex flex-col gap-1 text-sm">Perjalanan
        <select value={dir} onChange={(e) => setDir(e.target.value as TripDirection)} className={`${inputCls} w-36`}>
          {TRIP_DIRECTIONS.map((d) => <option key={d} value={d}>{TRIP_DIRECTION_LABELS[d]}</option>)}
        </select>
      </label>
      <Button type="submit" className="h-11" disabled={pending}>Tandai tidak ikut</Button>
      <ErrorText error={error} />
    </form>
  );
}

export function UndoSkip({ id }: { id: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="flex flex-col gap-1">
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => send("DELETE", `/transport/skips/${id}`, undefined)}>Batalkan</Button>
      <ErrorText error={error} />
    </span>
  );
}

// ───────────── Notifikasi rutin dan usulan halte (FR-41.1, FR-39.5) ─────────────

/** Wali mematikan/menyalakan notifikasi naik/turun untuk anak ini. Tidak naik pulang dan pembatalan tetap dikirim. */
export function MuteToggle({ studentId, muted }: { studentId: string; muted: boolean }) {
  const { pending, error, send } = useSend();
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">{muted ? "Notifikasi naik/turun rutin dimatikan untuk anak ini." : "Anda menerima notifikasi setiap anak naik dan turun."} Pemberitahuan tidak naik saat pulang, pembatalan, dan keterlambatan tetap dikirim.</p>
      <Button type="button" variant="outline" className="h-11 self-start" aria-pressed={muted} disabled={pending} onClick={() => send("PUT", "/transport/mute", { studentId, muted: !muted })}>
        {muted ? "Nyalakan notifikasi naik/turun" : "Matikan notifikasi naik/turun"}
      </Button>
      <ErrorText error={error} />
    </div>
  );
}

/** Wali mengusulkan halte baru; koordinator membuat atau menolak dengan alasan. */
export function StopProposalForm({ studentId, pendingCount }: { studentId: string; pendingCount: number }) {
  if (pendingCount >= STOP_PROPOSAL_MAX_PENDING) return <p className="text-sm text-muted-foreground">Masih ada {pendingCount} usulan yang menunggu keputusan koordinator.</p>;
  return (
    <InlineForm
      method="POST"
      path="/transport/stop-proposals"
      schema={StopProposalSchema}
      submitLabel="Kirim usulan halte"
      resetOnSuccess
      transform={(v) => ({ ...v, studentId })}
      className="grid gap-3 sm:grid-cols-3"
      fields={(errors) => (
        <>
          <TextField name="name" label="Nama halte" required errors={errors} placeholder="Jl. Kenanga depan masjid" />
          <TextField name="landmark" label="Penanda" errors={errors} placeholder="Pagar hijau, seberang apotek" />
          <TextField name="note" label="Catatan untuk koordinator" errors={errors} />
        </>
      )}
    />
  );
}

/** Koordinator: buat halte dari usulan (nama/penanda boleh disunting) atau tolak dengan alasan. */
export function StopProposalDecision({ p }: { p: StopProposalView }) {
  const { pending, error, send } = useSend();
  const [name, setName] = useState(p.name);
  const [landmark, setLandmark] = useState(p.landmark ?? "");
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", `/transport/stop-proposals/${p.id}/decision`, { approve: true, name: name.trim(), landmark: landmark.trim() || null }); }}>
        <label className="flex flex-col gap-1 text-sm">Nama halte<input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} w-64 max-w-full`} /></label>
        <label className="flex flex-col gap-1 text-sm">Penanda<input maxLength={160} value={landmark} onChange={(e) => setLandmark(e.target.value)} className={`${inputCls} w-64 max-w-full`} /></label>
        <Button type="submit" className="h-11" disabled={pending}>Buat halte</Button>
      </form>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", `/transport/stop-proposals/${p.id}/decision`, { approve: false, reason: reason.trim() }); }}>
        <label className="flex flex-col gap-1 text-sm">Alasan penolakan<input required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} w-80 max-w-full`} /></label>
        <Button type="submit" variant="outline" className="h-11" disabled={pending}>Tolak</Button>
      </form>
      <ErrorText error={error} />
    </div>
  );
}
