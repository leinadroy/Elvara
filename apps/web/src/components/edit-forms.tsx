"use client";

import {
  CatalogItemSchema,
  ExSessionSchema,
  LeaveRequestSchema,
  ROOM_TYPE_LABELS,
  RoomBookingSchema,
  UpdateAcademicYearSchema,
  UpdateAnnouncementSchema,
  UpdateBuildingSchema,
  UpdateFloorSchema,
  UpdateRoomBlockSchema,
  UpdateRoomSchema,
  UpdateSchoolSchema,
  UpdateTicketSchema,
  UpdateWorkShiftSchema,
  type CatalogItemView,
  type ExSessionView,
  type LeaveRequestView,
  type MaintenanceOptions,
  type RoomBlockView,
  type RoomBookingView,
  type SchoolView,
  type TicketView,
  type WorkShiftView,
} from "@smart-school/contracts";
import { useState } from "react";
import { SelectField, TextAreaField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";

type Opt = { value: string; label: string };

export function EditSchoolForm({ school }: { school: SchoolView }) {
  return (
    <InlineForm
      method="PATCH"
      path="/school"
      schema={UpdateSchoolSchema}
      submitLabel="Simpan profil"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <TextField name="name" label="Nama sekolah" required defaultValue={school.name} errors={e} />
          <TextField name="npsn" label="NPSN" inputMode="numeric" defaultValue={school.npsn} errors={e} />
          <div className="sm:col-span-2"><TextField name="address" label="Alamat" defaultValue={school.address} errors={e} /></div>
        </>
      )}
    />
  );
}

/** Form ubah satu kolom nama (gedung atau lantai). */
export function EditNameForm({ kind, id, name }: { kind: "building" | "floor"; id: string; name: string }) {
  return (
    <InlineForm
      method="PATCH"
      path={kind === "building" ? `/buildings/${id}` : `/floors/${id}`}
      schema={kind === "building" ? UpdateBuildingSchema : UpdateFloorSchema}
      submitLabel="Simpan"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => <TextField name="name" label={kind === "building" ? "Nama gedung" : "Nama lantai"} required defaultValue={name} errors={e} />}
    />
  );
}

export function EditRoomForm({ room }: { room: { id: string; name: string; type: string; capacity: number | null } }) {
  return (
    <InlineForm
      method="PATCH"
      path={`/rooms/${room.id}`}
      schema={UpdateRoomSchema}
      submitLabel="Simpan ruang"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-3"
      transform={(v) => ({ ...v, capacity: v.capacity === "" ? null : v.capacity })}
      fields={(e) => (
        <>
          <TextField name="name" label="Nama ruang" required defaultValue={room.name} errors={e} />
          <SelectField name="type" label="Jenis" defaultValue={room.type} options={Object.entries(ROOM_TYPE_LABELS).map(([value, label]) => ({ value, label }))} errors={e} />
          <TextField name="capacity" label="Kapasitas" type="number" inputMode="numeric" defaultValue={room.capacity} errors={e} />
        </>
      )}
    />
  );
}

export function EditAcademicYearForm({ year }: { year: { id: string; name: string; startDate: string; endDate: string } }) {
  return (
    <InlineForm
      method="PUT"
      path={`/academic-years/${year.id}`}
      schema={UpdateAcademicYearSchema}
      submitLabel="Simpan tahun ajaran"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="name" label="Nama" required defaultValue={year.name} errors={e} description="Format 2026/2027." />
          <TextField name="startDate" label="Mulai" type="date" required defaultValue={year.startDate} errors={e} />
          <TextField name="endDate" label="Selesai" type="date" required defaultValue={year.endDate} errors={e} description="Semester harus tetap di dalam rentang." />
        </>
      )}
    />
  );
}

export function EditAnnouncementForm({ id, title, body }: { id: string; title: string; body: string }) {
  return (
    <InlineForm
      method="PUT"
      path={`/announcements/${id}`}
      schema={UpdateAnnouncementSchema}
      submitLabel="Simpan pengumuman"
      resetOnSuccess={false}
      className="grid gap-3"
      fields={(e) => (
        <>
          <TextField name="title" label="Judul" required defaultValue={title} errors={e} />
          <TextAreaField name="body" label="Isi" required defaultValue={body} errors={e} description="Sasaran penerima tidak berubah." />
        </>
      )}
    />
  );
}

export function EditShiftForm({ shift, rooms }: { shift: WorkShiftView; rooms: Opt[] }) {
  return (
    <InlineForm
      method="PUT"
      path={`/work-shifts/${shift.id}`}
      schema={UpdateWorkShiftSchema}
      submitLabel="Simpan tugas"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="title" label="Tugas" required defaultValue={shift.title} errors={e} />
          <TextField name="date" label="Tanggal" type="date" required defaultValue={shift.date} errors={e} />
          <SelectField name="roomId" label="Lokasi" placeholder="Belum ditentukan" defaultValue={shift.room?.id} options={rooms} errors={e} />
          <TextField name="startTime" label="Mulai" type="time" required defaultValue={shift.startTime} errors={e} />
          <TextField name="endTime" label="Selesai" type="time" required defaultValue={shift.endTime} errors={e} description="Lebih awal dari jam mulai = selesai keesokan harinya (jaga malam)." />
          <TextField name="note" label="Catatan" defaultValue={shift.note} errors={e} />
        </>
      )}
    />
  );
}

export function EditLeaveForm({ request, types }: { request: LeaveRequestView; types: Opt[] }) {
  return (
    <InlineForm<{ days: number }>
      method="PUT"
      path={`/me/leave-requests/${request.id}`}
      schema={LeaveRequestSchema}
      submitLabel="Simpan pengajuan"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="leaveTypeId" label="Jenis" required defaultValue={request.type.id} options={types} errors={e} />
          <TextField name="startDate" label="Mulai" type="date" required defaultValue={request.startDate} errors={e} />
          <TextField name="endDate" label="Selesai" type="date" required defaultValue={request.endDate} errors={e} />
          <div className="sm:col-span-3"><TextAreaField name="reason" label="Alasan" required defaultValue={request.reason} errors={e} /></div>
        </>
      )}
    />
  );
}

export function EditCatalogItemForm({ item }: { item: CatalogItemView }) {
  return (
    <InlineForm
      method="PUT"
      path={`/library/items/${item.id}`}
      schema={CatalogItemSchema}
      submitLabel="Simpan judul"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <TextField name="title" label="Judul" required defaultValue={item.title} errors={e} />
          <TextField name="author" label="Penulis" defaultValue={item.author} errors={e} />
          <TextField name="publisher" label="Penerbit" defaultValue={item.publisher} errors={e} />
          <TextField name="publishedYear" label="Tahun terbit" type="number" inputMode="numeric" defaultValue={item.publishedYear} errors={e} />
          <TextField name="isbn" label="ISBN" defaultValue={item.isbn} errors={e} />
          <TextField name="category" label="Kategori" defaultValue={item.category} errors={e} />
        </>
      )}
    />
  );
}

export function EditCopyLocationForm({ copyId, location }: { copyId: string; location: string | null }) {
  return (
    <InlineForm
      method="PATCH"
      path={`/library/copies/${copyId}`}
      submitLabel="Simpan lokasi"
      resetOnSuccess={false}
      className="grid gap-3"
      fields={(e) => <TextField name="location" label="Lokasi rak" defaultValue={location} errors={e} />}
    />
  );
}

export function EditBookingForm({ booking, rooms }: { booking: RoomBookingView; rooms: Opt[] }) {
  return (
    <InlineForm
      method="PUT"
      path={`/facilities/bookings/${booking.id}`}
      schema={RoomBookingSchema}
      submitLabel="Simpan pemesanan"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="roomId" label="Ruang" required defaultValue={booking.room.id} options={rooms} errors={e} />
          <TextField name="date" label="Tanggal" type="date" required defaultValue={booking.date} errors={e} />
          <div className="grid grid-cols-2 gap-2">
            <TextField name="startTime" label="Mulai" type="time" required defaultValue={booking.startTime} errors={e} />
            <TextField name="endTime" label="Selesai" type="time" required defaultValue={booking.endTime} errors={e} />
          </div>
          <TextField name="title" label="Keperluan" required defaultValue={booking.title} errors={e} />
          <TextField name="participants" label="Jumlah peserta" type="number" inputMode="numeric" defaultValue={booking.participants} errors={e} />
          <input type="hidden" name="category" value={booking.category} />
        </>
      )}
    />
  );
}

export function EditBlockForm({ block, endDate, endTime }: { block: RoomBlockView; endDate: string; endTime: string }) {
  return (
    <InlineForm
      method="PUT"
      path={`/facilities/blocks/${block.id}`}
      schema={UpdateRoomBlockSchema}
      submitLabel="Simpan penutupan"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <div className="sm:col-span-3"><TextField name="reason" label="Alasan" required defaultValue={block.reason} errors={e} /></div>
          <TextField name="endDate" label="Sampai tanggal" type="date" required defaultValue={endDate} errors={e} />
          <TextField name="endTime" label="Jam" type="time" required defaultValue={endTime} errors={e} />
        </>
      )}
    />
  );
}

export function EditTicketForm({ ticket, options }: { ticket: TicketView; options: MaintenanceOptions }) {
  const [roomId, setRoomId] = useState(ticket.room.id);
  const assets = options.assets.filter((a) => a.roomId === roomId || a.id === ticket.asset?.id);
  return (
    <div onChange={(e) => { const el = e.target as unknown as HTMLSelectElement; if (el.name === "roomId") setRoomId(el.value); }}>
      <InlineForm
        method="PUT"
        path={`/maintenance/tickets/${ticket.id}`}
        schema={UpdateTicketSchema}
        submitLabel="Simpan laporan"
        resetOnSuccess={false}
        className="grid gap-3 sm:grid-cols-2"
        fields={(e) => (
          <>
            <SelectField name="roomId" label="Lokasi" required defaultValue={ticket.room.id} options={options.rooms.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))} errors={e} />
            <SelectField name="assetId" label="Aset" placeholder="Tidak terkait aset tertentu" defaultValue={ticket.asset?.id} options={assets.map((a) => ({ value: a.id, label: `${a.assetTag} · ${a.name}` }))} errors={e} />
            <div className="sm:col-span-2"><TextField name="title" label="Judul" required defaultValue={ticket.title} errors={e} /></div>
            <div className="sm:col-span-2"><TextAreaField name="description" label="Uraian" required defaultValue={ticket.description} errors={e} /></div>
          </>
        )}
      />
    </div>
  );
}

export function EditSessionForm({ session }: { session: ExSessionView }) {
  return (
    <InlineForm
      method="PUT"
      path={`/extracurricular-sessions/${session.id}`}
      schema={ExSessionSchema}
      submitLabel="Simpan sesi"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      fields={(e) => (
        <>
          <TextField name="date" label="Tanggal" type="date" required defaultValue={session.date} errors={e} />
          <TextField name="startTime" label="Mulai" type="time" required defaultValue={session.startTime} errors={e} />
          <TextField name="endTime" label="Selesai" type="time" required defaultValue={session.endTime} errors={e} />
          <TextField name="topic" label="Materi" defaultValue={session.topic} errors={e} />
        </>
      )}
    />
  );
}
