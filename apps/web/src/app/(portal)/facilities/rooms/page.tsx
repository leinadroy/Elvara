import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import type { BookableRoomView, RoomBlockView } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, DeniedState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { BlockForm } from "@/components/services/room-forms";
import { apiGet, getMe } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";
import { EditToggle } from "@/components/edit-toggle";
import { EditBlockForm } from "@/components/edit-forms";

export const metadata: Metadata = { title: "Pengaturan ruang" };

/** ISO → tanggal dan jam Asia/Jakarta untuk mengisi form. */
const jkt = (iso: string) => ({
  date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(iso)),
  time: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)),
});

async function Content() {
  await connection();
  const me = await getMe();
  if (!me.permissions.includes("facilities:manage")) return <DeniedState message="Pengaturan ruang hanya untuk pengelola fasilitas. Untuk memesan ruang, buka Pemesanan ruang." />;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [rooms, blocks] = await Promise.all([apiGet<BookableRoomView[]>("/facilities/rooms"), apiGet<RoomBlockView[]>("/facilities/blocks")]);
  if (!rooms.ok) return <ApiErrorState status={rooms.status} error={rooms.error} />;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Penutupan ruang" description="Ruang yang ditutup tidak dapat dipesan. Pemesanan disetujui yang terdampak tidak dibatalkan otomatis; pemohonnya diberi tahu.">
        {!blocks.ok ? <ApiErrorState status={blocks.status} error={blocks.error} /> : !blocks.data.length ? <p className="text-sm text-muted-foreground">Tidak ada penutupan yang berlaku.</p> : (
          <ul className="divide-y text-sm">
            {blocks.data.map((b) => (
              <li key={b.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">{b.room.code} · {b.room.name}</span>
                  <span>{b.reason}</span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(b.startsAt)} – {b.endsAt ? formatDateTime(b.endsAt) : "sampai tiket ditutup"}</span>
                  {b.ticket && <Link href={`/maintenance/tickets/${b.ticket.id}`} className="text-xs text-primary underline">Tiket {b.ticket.ticketNo}</Link>}
                  {b.affectedBookings.length > 0 && (
                    <span className="text-xs text-primary">Pemesanan terdampak: {b.affectedBookings.map((a) => `${a.title} (${formatDate(a.date)} ${a.startTime})`).join("; ")}</span>
                  )}
                </div>
                {!b.ticket && (
                  <span className="flex flex-wrap items-start gap-1">
                    <EditToggle><EditBlockForm block={b} endDate={b.endsAt ? jkt(b.endsAt).date : today} endTime={b.endsAt ? jkt(b.endsAt).time : "17:00"} /></EditToggle>
                    <ActionButton path={`/facilities/blocks/${b.id}/end`} label="Akhiri penutupan" size="xs" confirm={`Buka kembali ${b.room.code} sekarang?`} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <BlockForm rooms={rooms.data.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))} today={today} />
      </Section>
      <Section title="Ruang yang dapat dipesan" description="Hanya ruang yang ditandai yang muncul di form pemesanan.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-2 py-2 font-medium">Ruang</th>
                <th className="px-2 py-2 font-medium">Gedung</th>
                <th className="px-2 py-2 font-medium">Kapasitas</th>
                <th className="px-2 py-2 font-medium">Pemesanan</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rooms.data.map((r) => (
                <tr key={r.id}>
                  <td className="px-2 py-2">{r.code} · {r.name} {r.blockedNow && <StatusPill tone="bad">Ditutup</StatusPill>}</td>
                  <td className="px-2 py-2">{r.building}</td>
                  <td className="px-2 py-2 tabular-nums">{r.capacity ?? "—"}</td>
                  <td className="px-2 py-2">
                    <span className="flex flex-wrap items-center gap-2">
                      {r.bookable ? <StatusPill tone="ok">Dapat dipesan</StatusPill> : <StatusPill>Tidak</StatusPill>}
                      <ActionButton method="PUT" path={`/facilities/rooms/${r.id}/bookable`} body={{ bookable: !r.bookable }} label={r.bookable ? "Hentikan" : "Izinkan"} size="xs" variant="ghost" />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

export default function RoomSettingsPage() {
  return (
    <>
      <PageHeader title="Pengaturan ruang" description="Tentukan ruang yang dapat dipesan dan catat penutupan ruang." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content /></Suspense>
    </>
  );
}
