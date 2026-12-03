"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import {
  EXIT_REASON_LABELS,
  ExitPermitSchema,
  PreregisterVisitSchema,
  SecurityPostSchema,
  WalkInVisitSchema,
  type ExitPermitView,
  type PickupOption,
  type VisitorMatch,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { SelectField, TextField, toOptions } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { apiGetClient, apiSend } from "@/lib/api-client";
import { selectClass } from "@/lib/ui";
import { vehiclePayload, VisitVehicleFields, type AreaOpt, type VehicleDraft } from "./vehicle-forms";

type Opt = { value: string; label: string };
type Post = { id: string; name: string };

const inputCls = "h-11 rounded-lg border bg-background px-3 text-base text-foreground";

/** Aksi satu tombol/form kecil: kirim, muat ulang data server, tampilkan galat. */
function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (method: "POST" | "PUT", path: string, body: unknown, after?: () => void) =>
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

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

/** Pilihan pos: tersembunyi bila hanya satu pos yang sedang dijaga. */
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

// ───────────── Petugas: tamu ─────────────

export function CheckInAction({ visitId, posts, areas = [], buildingId = null }: { visitId: string; posts: Post[]; areas?: AreaOpt[]; buildingId?: string | null }) {
  const { pending, error, send } = useSend();
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
  const [badge, setBadge] = useState("");
  const [checked, setChecked] = useState(false);
  const [vehicle, setVehicle] = useState<VehicleDraft>(null);
  const id = useId();
  if (!posts.length) return null;
  return (
    <form className="flex flex-col gap-3 border-t pt-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/visits/${visitId}/check-in`, { postId, badgeNo: badge.trim() || null, idChecked: checked || undefined, vehicle: vehiclePayload(vehicle) }, () => setVehicle(null)); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Nomor badge (opsional)
          <input value={badge} onChange={(e) => setBadge(e.target.value)} maxLength={20} className={inputCls} />
        </label>
        <PostChoice posts={posts} value={postId} onChange={setPostId} />
        <VisitVehicleFields areas={areas} buildingId={buildingId} value={vehicle} onChange={setVehicle} />
      </div>
      <label htmlFor={id} className="flex items-center gap-3 text-base">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-6 accent-primary" />
        Identitas tamu sudah diperiksa
      </label>
      <Button type="submit" size="lg" className="h-12 text-base" disabled={pending}>{pending ? "Mencatat…" : "Check-in tamu"}</Button>
      <ErrorText error={error} />
    </form>
  );
}

export function CheckOutAction({ visitId, visitor, posts, vehicle }: { visitId: string; visitor: string; posts: Post[]; vehicle?: { plate: string; status: string } | null }) {
  const { pending, error, send } = useSend();
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
  const inside = vehicle?.status === "INSIDE";
  const [withVehicle, setWithVehicle] = useState(true);
  const id = useId();
  if (!posts.length) return null;
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <PostChoice posts={posts} value={postId} onChange={setPostId} />
      {inside && (
        <label htmlFor={id} className="flex items-center gap-3 text-base">
          <input id={id} type="checkbox" checked={withVehicle} onChange={(e) => setWithVehicle(e.target.checked)} className="size-6 accent-primary" />
          Catat juga kendaraan <span className="font-mono font-semibold">{vehicle!.plate}</span> keluar
        </label>
      )}
      <ConfirmButton label="Check-out tamu" variant="default" size="lg" disabled={pending} confirm={`Catat ${visitor} sudah keluar dan badge dikembalikan${inside && withVehicle ? `, kendaraan ${vehicle!.plate} juga keluar` : ""}?`} confirmLabel="Ya, check-out" onConfirm={() => send("POST", `/security/visits/${visitId}/check-out`, { postId, vehicleExit: inside && withVehicle })} />
      <ErrorText error={error} />
    </div>
  );
}

/** Nama, instansi, telepon dengan pencarian tamu berulang (FR-27.7). Memilih tamu mengisi visitorId. */
function VisitorFields({ errors }: { errors: Record<string, string[]> }) {
  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [phone, setPhone] = useState("");
  const [picked, setPicked] = useState<VisitorMatch | null>(null);
  const [matches, setMatches] = useState<VisitorMatch[]>([]);
  useEffect(() => {
    if (picked || name.trim().length < 2) return;
    const t = setTimeout(async () => {
      const r = await apiGetClient<VisitorMatch[]>(`/security/visitors?q=${encodeURIComponent(name.trim())}`);
      setMatches(r.ok ? r.data : []);
    }, 300);
    return () => clearTimeout(t);
  }, [name, picked]);
  const err = (k: string) => errors[k]?.[0];
  return (
    <>
      <input type="hidden" name="visitorId" value={picked?.id ?? ""} />
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span>Nama tamu <span className="text-destructive">*</span></span>
        <input name="fullName" value={name} autoComplete="off" onChange={(e) => { setName(e.target.value); setPicked(null); if (e.target.value.trim().length < 2) setMatches([]); }} className={inputCls} aria-invalid={err("fullName") ? true : undefined} />
        {err("fullName") && <span className="text-xs text-destructive">{err("fullName")}</span>}
        {picked && <span className="text-xs text-muted-foreground">Tamu yang pernah datang{picked.lastVisitDate ? ` (terakhir ${picked.lastVisitDate})` : ""}. Data kontak dapat diperbarui.</span>}
      </label>
      {!picked && matches.length > 0 && (
        <ul className="flex flex-col divide-y rounded-lg border sm:col-span-2" aria-label="Tamu yang pernah datang">
          {matches.map((m) => (
            <li key={m.id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { setPicked(m); setName(m.fullName); setOrg(m.organization ?? ""); setPhone(m.phone ?? ""); setMatches([]); }}>
                <span className="font-medium">{m.fullName}</span> <span className="text-muted-foreground">{[m.organization, m.phone].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="flex flex-col gap-1 text-sm">
        Instansi (opsional)
        <input name="organization" value={org} onChange={(e) => setOrg(e.target.value)} className={inputCls} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Telepon (opsional)
        <input name="phone" value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} className={inputCls} aria-invalid={err("phone") ? true : undefined} />
        {err("phone") && <span className="text-xs text-destructive">{err("phone")}</span>}
      </label>
    </>
  );
}

/** Tamu datang langsung: daftar dan check-in sekaligus di pos (FR-27.2). */
export function WalkInForm({ posts, buildings, hosts, areas = [] }: { posts: Post[]; buildings: Opt[]; hosts: Opt[]; areas?: AreaOpt[] }) {
  const [vehicle, setVehicle] = useState<VehicleDraft>(null);
  const [building, setBuilding] = useState(buildings[0]?.value ?? "");
  if (!posts.length) return <p className="text-sm text-muted-foreground">Pendaftaran tamu di pos hanya saat Anda sedang bertugas.</p>;
  return (
    <InlineForm
      path="/security/visits"
      schema={WalkInVisitSchema}
      submitLabel="Daftarkan dan check-in"
      booleans={["idChecked"]}
      className="grid gap-3 sm:grid-cols-2"
      onSuccess={() => setVehicle(null)}
      transform={(v) => ({ ...v, idChecked: v.idChecked || undefined, postId: v.postId ?? posts[0]!.id, vehicle: vehiclePayload(vehicle) })}
      fields={(e) => (
        <>
          <VisitorFields errors={e} />
          <SelectField name="hostEmployeeId" label="Menemui (pegawai)" required placeholder="Pilih pegawai" options={hosts} errors={e} />
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Gedung tujuan <span className="text-destructive">*</span></span>
            <select name="buildingId" value={building} onChange={(ev) => setBuilding(ev.target.value)} className={selectClass}>
              {buildings.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
            {e.buildingId && <span className="text-xs text-destructive">{e.buildingId[0]}</span>}
          </label>
          <div className="sm:col-span-2"><TextField name="purpose" label="Keperluan" required errors={e} /></div>
          <TextField name="endTime" label="Perkiraan selesai (opsional)" type="time" errors={e} />
          <TextField name="badgeNo" label="Nomor badge (opsional)" errors={e} />
          {posts.length > 1 ? <SelectField name="postId" label="Pos" required options={posts.map((p) => ({ value: p.id, label: p.name }))} errors={e} /> : null}
          <label className="flex items-center gap-3 text-base sm:col-span-2">
            <input type="checkbox" name="idChecked" className="size-6 accent-primary" />
            Identitas tamu sudah diperiksa
          </label>
          {e.idChecked && <p className="text-xs text-destructive sm:col-span-2">{e.idChecked[0]}</p>}
          <VisitVehicleFields areas={areas} buildingId={building || null} value={vehicle} onChange={setVehicle} errors={e} />
        </>
      )}
    />
  );
}

// ───────────── Pegawai: praregistrasi ─────────────

export function PreregisterForm({ buildings, today }: { buildings: Opt[]; today: string }) {
  return (
    <InlineForm
      path="/visits"
      schema={PreregisterVisitSchema}
      submitLabel="Daftarkan tamu"
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <VisitorFields errors={e} />
          <TextField name="date" label="Tanggal" type="date" required defaultValue={today} errors={e} />
          <SelectField name="buildingId" label="Gedung tujuan" required options={buildings} defaultValue={buildings[0]?.value} errors={e} />
          <TextField name="startTime" label="Jam datang" type="time" required errors={e} />
          <TextField name="endTime" label="Perkiraan selesai (opsional)" type="time" errors={e} description="Petugas diingatkan bila tamu belum check-out 30 menit setelahnya." />
          <div className="sm:col-span-2"><TextField name="purpose" label="Keperluan" required errors={e} /></div>
        </>
      )}
    />
  );
}

/** Aksi dengan alasan wajib (batalkan kunjungan / izin). */
export function ReasonAction({ path, label, subject }: { path: string; label: string; subject: string }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>{label}</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", path, { reason: reason.trim() }, () => setOpen(false)); }}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Alasan ({subject})
        <input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-64 rounded-md border bg-background px-2 text-sm text-foreground" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>{label}</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Tutup</Button>
      <ErrorText error={error} />
    </form>
  );
}

// ───────────── Izin keluar ─────────────

/** Pengajuan izin keluar oleh wali (portal) atau wali kelas/admin (FR-28.1/28.2). */
export function ExitPermitForm({ students, posts, today }: { students: { id: string; label: string }[]; posts: Post[]; today: string }) {
  const [studentId, setStudentId] = useState(students.length === 1 ? students[0]!.id : "");
  const [options, setOptions] = useState<PickupOption[] | null>(null);
  const [choice, setChoice] = useState("");
  const pickStudent = (id: string) => {
    setStudentId(id);
    setOptions(null);
    setChoice("");
  };
  useEffect(() => {
    if (!studentId) return;
    let live = true;
    apiGetClient<PickupOption[]>(`/exit-permits/pickup-options?studentId=${studentId}`).then((r) => {
      if (!live) return;
      setOptions(r.ok ? r.data : []);
      setChoice(r.ok && r.data[0] ? r.data[0].guardianId : "OTHER");
    });
    return () => { live = false; };
  }, [studentId]);
  if (!students.length) return <p className="text-sm text-muted-foreground">Tidak ada siswa yang dapat Anda ajukan izinnya.</p>;
  return (
    <InlineForm
      path="/exit-permits"
      schema={ExitPermitSchema}
      submitLabel="Ajukan izin keluar"
      className="grid gap-3 sm:grid-cols-2"
      onSuccess={() => setChoice(options?.[0]?.guardianId ?? "OTHER")}
      transform={(v) => ({ ...v, studentId, pickupGuardianId: choice && choice !== "OTHER" ? choice : null, pickupName: choice === "OTHER" ? v.pickupName : null, pickupRelation: choice === "OTHER" ? v.pickupRelation : null })}
      fields={(e) => (
        <>
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span>Siswa <span className="text-destructive">*</span></span>
            <select value={studentId} onChange={(ev) => pickStudent(ev.target.value)} className={inputCls} disabled={students.length === 1}>
              {students.length > 1 && <option value="">Pilih siswa</option>}
              {students.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            {e.studentId && <span className="text-xs text-destructive">{e.studentId[0]}</span>}
          </label>
          <TextField name="date" label="Tanggal" type="date" required defaultValue={today} errors={e} />
          <TextField name="plannedTime" label="Jam keluar" type="time" required errors={e} />
          <SelectField name="reasonCategory" label="Alasan" required placeholder="Pilih alasan" options={toOptions(EXIT_REASON_LABELS)} errors={e} />
          <TextField name="reasonNote" label="Keterangan (opsional)" errors={e} />
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span>Penjemput <span className="text-destructive">*</span></span>
            <select value={choice} onChange={(ev) => setChoice(ev.target.value)} className={inputCls} disabled={!studentId || options === null}>
              {options === null && <option value="">{studentId ? "Memuat…" : "Pilih siswa dulu"}</option>}
              {options?.map((o) => <option key={o.guardianId} value={o.guardianId}>{o.name} ({o.relationship})</option>)}
              {options !== null && <option value="OTHER">Orang lain (isi nama dan hubungan)</option>}
            </select>
            <span className="text-xs text-muted-foreground">Hanya wali yang berhak menjemput yang tercantum. Penjemput menunjukkan identitas di pos.</span>
          </label>
          {choice === "OTHER" && (
            <>
              <TextField name="pickupName" label="Nama penjemput" required errors={e} />
              <TextField name="pickupRelation" label="Hubungan dengan siswa" required placeholder="mis. Paman, Kakak" errors={e} />
            </>
          )}
          {posts.length > 0 && <SelectField name="exitPostId" label="Pos keluar (opsional)" placeholder="Pos mana pun di gedung siswa" options={posts.map((p) => ({ value: p.id, label: p.name }))} errors={e} />}
        </>
      )}
    />
  );
}

/** Keputusan wali kelas/admin (FR-28.3); untuk izin perlu tinjauan, penjemput dapat diperbarui (FR-28.5). */
export function PermitDecision({ permit }: { permit: ExitPermitView }) {
  const { pending, error, send } = useSend();
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const review = permit.status === "NEEDS_REVIEW";
  const decide = (decision: "APPROVE" | "REJECT") =>
    send("POST", `/exit-permits/${permit.id}/decision`, { decision, note: note.trim() || null, version: permit.version, ...(review && name.trim() ? { pickupName: name.trim(), pickupRelation: relation.trim() } : {}) });
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      {review && (
        <div className="grid gap-2 sm:grid-cols-2">
          <p className="text-sm sm:col-span-2">Petugas menandai penjemput tidak sesuai. Perbarui penjemput bila sudah dikonfirmasi ke wali, lalu setujui ulang.</p>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Nama penjemput baru<input value={name} onChange={(e) => setName(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Hubungan<input value={relation} onChange={(e) => setRelation(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
        </div>
      )}
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Catatan (wajib bila menolak)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" aria-label={`Catatan keputusan izin ${permit.student.fullName}`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <ConfirmButton label={review ? "Setujui ulang" : "Setujui"} variant="default" disabled={pending} confirm={`Setujui izin keluar ${permit.student.fullName}?`} confirmLabel="Ya, setujui" onConfirm={() => decide("APPROVE")} />
        <ConfirmButton label="Tolak" disabled={pending} confirm={`Tolak izin keluar ${permit.student.fullName}?`} confirmLabel="Ya, tolak" onConfirm={() => decide("REJECT")} />
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** Pelepasan di pos (FR-28.4) atau penjemput tidak sesuai (FR-28.5). */
export function ReleaseAction({ permit, posts }: { permit: ExitPermitView; posts: Post[] }) {
  const { pending, error, send } = useSend();
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
  const [desc, setDesc] = useState("");
  const [verified, setVerified] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [note, setNote] = useState("");
  const id = useId();
  if (!posts.length) return null;
  if (mismatch)
    return (
      <form className="flex flex-col gap-3 border-t pt-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/exit-permits/${permit.id}/mismatch`, { postId, note: note.trim() }, () => setMismatch(false)); }}>
        <p className="text-sm">Siswa <span className="font-semibold">tidak dilepas</span>. Koordinator dan wali kelas akan diberi tahu.</p>
        <label className="flex flex-col gap-1 text-sm">
          Siapa yang datang?
          <input value={note} onChange={(e) => setNote(e.target.value)} required minLength={5} placeholder="mis. Tetangga bernama Sari, tidak tercantum di izin" className={inputCls} />
        </label>
        <PostChoice posts={posts} value={postId} onChange={setPostId} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="lg" variant="destructive" className="h-12 text-base" disabled={pending}>Laporkan penjemput tidak sesuai</Button>
          <Button type="button" size="lg" variant="ghost" className="h-12" onClick={() => setMismatch(false)}>Kembali</Button>
        </div>
        <ErrorText error={error} />
      </form>
    );
  return (
    <form className="flex flex-col gap-3 border-t pt-3" onSubmit={(e) => { e.preventDefault(); send("POST", `/security/exit-permits/${permit.id}/release`, { postId, pickupDescription: desc.trim(), pickupVerified: verified || undefined }); }}>
      <label className="flex flex-col gap-1 text-sm">
        Penjemput yang datang dan identitas yang diperiksa
        <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={`mis. ${permit.pickup.name}, KTP dicek`} className={inputCls} />
      </label>
      <PostChoice posts={posts} value={postId} onChange={setPostId} />
      <label htmlFor={id} className="flex items-center gap-3 text-base">
        <input id={id} type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} className="size-6 accent-primary" />
        Penjemput sesuai izin: {permit.pickup.name}
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" className="h-12 text-base" disabled={pending}>{pending ? "Mencatat…" : "Lepas siswa"}</Button>
        <Button type="button" size="lg" variant="outline" className="h-12 text-base" onClick={() => setMismatch(true)}>Penjemput tidak sesuai</Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

// ───────────── Koordinator: pos ─────────────

export function AddPostForm({ rooms }: { rooms: Opt[] }) {
  return (
    <InlineForm
      path="/security/posts"
      schema={SecurityPostSchema}
      submitLabel="Jadikan pos jaga"
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => <SelectField name="roomId" label="Ruang" required placeholder="Pilih ruang" options={rooms} errors={e} description="Pos menjaga gedung tempat ruangnya berada. Petugas ditugaskan lewat Jadwal tugas staf dengan lokasi ruang ini." />}
    />
  );
}
