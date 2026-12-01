"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  ASSET_CONDITION_LABELS,
  ASSET_STATUS_LABELS,
  AssetSchema,
  MoveAssetSchema,
  TICKET_PRIORITY_LABELS,
  TicketAssignSchema,
  TicketSchema,
  UpdateAssetSchema,
  type AssetView,
  type MaintenanceOptions,
  type TicketView,
} from "@smart-school/contracts";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiSend } from "@/lib/api-client";

const conditionOpts = Object.entries(ASSET_CONDITION_LABELS).map(([value, label]) => ({ value, label }));
const statusOpts = Object.entries(ASSET_STATUS_LABELS).map(([value, label]) => ({ value, label }));

export function TicketForm({ options, defaultRoomId, defaultAssetId }: { options: MaintenanceOptions; defaultRoomId?: string; defaultAssetId?: string }) {
  const router = useRouter();
  const [roomId, setRoomId] = useState(defaultRoomId ?? "");
  const assets = options.assets.filter((a) => !roomId || a.roomId === roomId);
  return (
    <div onChange={(e) => { const el = e.target as unknown as HTMLSelectElement; if (el.name === "roomId") setRoomId(el.value); }}>
      <InlineForm<{ id: string; ticketNo: string }>
        path="/maintenance/tickets"
        schema={TicketSchema}
        submitLabel="Kirim laporan"
        booleans={["roomUnsafe"]}
        className="grid gap-3 sm:grid-cols-2"
        onSuccess={(d) => router.push(`/maintenance/tickets/${d.id}`)}
        onCancel={() => setRoomId(defaultRoomId ?? "")}
        fields={(e) => (
          <>
            <SelectField name="roomId" label="Lokasi" required placeholder="Pilih ruang…" defaultValue={defaultRoomId} options={options.rooms.map((r) => ({ value: r.id, label: `${r.code} · ${r.name} (${r.building})` }))} errors={e} />
            <SelectField name="assetId" label="Aset (bila tahu)" placeholder="Tidak terkait aset tertentu" defaultValue={defaultAssetId} options={assets.map((a) => ({ value: a.id, label: `${a.assetTag} · ${a.name}` }))} errors={e} />
            <div className="sm:col-span-2"><TextField name="title" label="Judul" required errors={e} placeholder="mis. Keran wastafel bocor" /></div>
            <div className="sm:col-span-2"><TextAreaField name="description" label="Uraian kerusakan" required errors={e} description="Apa yang rusak, sejak kapan, dan dampaknya." /></div>
            <div className="sm:col-span-2"><CheckboxField name="roomUnsafe" label="Ruang tidak aman dipakai" description="Ruang langsung ditutup dan tidak dapat dipesan sampai tiket ditutup." /></div>
          </>
        )}
      />
    </div>
  );
}

export function AssignForm({ ticket, technicians }: { ticket: TicketView; technicians: MaintenanceOptions["technicians"] }) {
  return (
    <InlineForm
      path={`/maintenance/tickets/${ticket.id}/assign`}
      schema={TicketAssignSchema}
      submitLabel={ticket.assignee ? "Ubah penugasan" : "Tugaskan"}
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="priority" label="Prioritas" required defaultValue={ticket.priority ?? "MEDIUM"} options={Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => ({ value, label }))} errors={e} />
          <SelectField name="assigneeEmployeeId" label="Petugas" required placeholder="Pilih pegawai…" defaultValue={ticket.assignee?.id} options={technicians.map((t) => ({ value: t.id, label: `${t.fullName} · ${t.position}` }))} errors={e} />
          <TextField name="note" label="Catatan" errors={e} />
        </>
      )}
    />
  );
}

/** Tombol langkah kerja petugas dan penutupan oleh pelapor/pengelola, dengan catatan opsional. */
export function TicketSteps({ ticket }: { ticket: TicketView }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (path: string, body: Record<string, unknown>) =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", path, { ...body, note: note.trim() || null });
      if (!res.ok) return setError(res.error.fieldErrors?.note?.[0] ?? res.error.message);
      setNote("");
      router.refresh();
    });
  const progress = (status: string) => send(`/maintenance/tickets/${ticket.id}/progress`, { status });
  const close = (action: string) => send(`/maintenance/tickets/${ticket.id}/close`, { action });
  const c = ticket.can;
  if (!c.work && !c.close && !c.reopen && !c.cancel) return null;
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Catatan langkah</span>
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="mis. Menunggu suku cadang dari toko" />
      </label>
      <div className="flex flex-wrap gap-2">
        {c.work && ticket.status !== "IN_PROGRESS" && <Button type="button" size="sm" disabled={pending} onClick={() => progress("IN_PROGRESS")}>Mulai kerjakan</Button>}
        {c.work && ticket.status !== "WAITING_PARTS" && <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => progress("WAITING_PARTS")}>Menunggu material</Button>}
        {c.work && <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => progress("RESOLVED")}>Selesai dikerjakan</Button>}
        {c.close && <Button type="button" size="sm" disabled={pending} onClick={() => close("CLOSE")}>Sudah beres, tutup tiket</Button>}
        {c.reopen && <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => close("REOPEN")}>Buka kembali</Button>}
        {c.cancel && <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => close("CANCEL")}>Batalkan laporan</Button>}
      </div>
      {(c.reopen || c.cancel) && <p className="text-xs text-muted-foreground">Membuka kembali atau membatalkan wajib dengan catatan.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function AssetForm({ rooms }: { rooms: { value: string; label: string }[] }) {
  return (
    <InlineForm
      path="/assets"
      schema={AssetSchema}
      submitLabel="Tambah aset"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="assetTag" label="Tag aset" required errors={e} placeholder="mis. PRJ-001" />
          <TextField name="name" label="Nama" required errors={e} />
          <TextField name="category" label="Kategori" required errors={e} placeholder="mis. Elektronik, Mebel" />
          <SelectField name="roomId" label="Lokasi" placeholder="Belum ditempatkan" options={rooms} errors={e} />
          <SelectField name="condition" label="Kondisi" defaultValue="GOOD" options={conditionOpts} errors={e} />
          <TextField name="serialNumber" label="Nomor seri" errors={e} />
          <TextField name="acquiredOn" label="Tanggal perolehan" type="date" errors={e} />
          <TextField name="warrantyUntil" label="Garansi sampai" type="date" errors={e} />
          <TextField name="vendor" label="Pemasok/toko" errors={e} />
          <TextField name="purchasePrice" label="Harga perolehan (Rp)" type="number" inputMode="numeric" errors={e} />
          <div className="sm:col-span-2"><TextField name="note" label="Catatan" errors={e} /></div>
        </>
      )}
    />
  );
}

export function AssetEditForm({ asset }: { asset: AssetView }) {
  return (
    <InlineForm
      method="PUT"
      path={`/assets/${asset.id}`}
      schema={UpdateAssetSchema}
      submitLabel="Simpan perubahan"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="name" label="Nama" required defaultValue={asset.name} errors={e} />
          <TextField name="category" label="Kategori" required defaultValue={asset.category} errors={e} />
          <SelectField name="condition" label="Kondisi" defaultValue={asset.condition} options={conditionOpts} errors={e} />
          <SelectField name="status" label="Status" defaultValue={asset.status} options={statusOpts} errors={e} />
          <TextField name="serialNumber" label="Nomor seri" defaultValue={asset.serialNumber} errors={e} />
          <TextField name="acquiredOn" label="Tanggal perolehan" type="date" defaultValue={asset.acquiredOn} errors={e} />
          <TextField name="warrantyUntil" label="Garansi sampai" type="date" defaultValue={asset.warrantyUntil} errors={e} />
          <TextField name="vendor" label="Pemasok/toko" defaultValue={asset.vendor} errors={e} />
          <TextField name="purchasePrice" label="Harga perolehan (Rp)" type="number" inputMode="numeric" defaultValue={asset.purchasePrice} errors={e} />
          <div className="sm:col-span-2 lg:col-span-3"><TextField name="note" label="Catatan" defaultValue={asset.note} errors={e} /></div>
        </>
      )}
    />
  );
}

export function MoveAssetForm({ assetId, rooms }: { assetId: string; rooms: { value: string; label: string }[] }) {
  return (
    <InlineForm
      path={`/assets/${assetId}/move`}
      schema={MoveAssetSchema}
      submitLabel="Pindahkan"
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <SelectField name="toRoomId" label="Lokasi baru" placeholder="Tidak ditempatkan (gudang)" options={rooms} errors={e} />
          <TextField name="note" label="Catatan" errors={e} />
        </>
      )}
    />
  );
}
