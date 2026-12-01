"use client";

import { RoomBlockSchema, RoomBookingSchema } from "@smart-school/contracts";
import { SelectField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";

type Opt = { value: string; label: string };

export function BookingForm({ rooms, today, defaultRoomId }: { rooms: Opt[]; today: string; defaultRoomId?: string }) {
  return (
    <InlineForm
      path="/facilities/bookings"
      schema={RoomBookingSchema}
      submitLabel="Ajukan pemesanan"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="roomId" label="Ruang" required placeholder="Pilih ruang…" options={rooms} defaultValue={defaultRoomId} errors={e} />
          <TextField name="date" label="Tanggal" type="date" required defaultValue={today} errors={e} />
          <div className="grid grid-cols-2 gap-2">
            <TextField name="startTime" label="Mulai" type="time" required defaultValue="09:00" errors={e} />
            <TextField name="endTime" label="Selesai" type="time" required defaultValue="10:00" errors={e} />
          </div>
          <TextField name="title" label="Keperluan" required errors={e} placeholder="mis. Rapat orang tua kelas 7" />
          <TextField name="participants" label="Jumlah peserta" type="number" inputMode="numeric" errors={e} />
        </>
      )}
    />
  );
}

export function BlockForm({ rooms, today }: { rooms: Opt[]; today: string }) {
  return (
    <InlineForm
      path="/facilities/blocks"
      schema={RoomBlockSchema}
      submitLabel="Tutup ruang"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="roomId" label="Ruang" required placeholder="Pilih ruang…" options={rooms} errors={e} />
          <div className="grid grid-cols-2 gap-2">
            <TextField name="startDate" label="Mulai tanggal" type="date" required defaultValue={today} errors={e} />
            <TextField name="startTime" label="Jam" type="time" required defaultValue="07:00" errors={e} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <TextField name="endDate" label="Sampai tanggal" type="date" required defaultValue={today} errors={e} />
            <TextField name="endTime" label="Jam" type="time" required defaultValue="17:00" errors={e} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3"><TextField name="reason" label="Alasan" required errors={e} placeholder="mis. Pengecatan ulang" /></div>
        </>
      )}
    />
  );
}
