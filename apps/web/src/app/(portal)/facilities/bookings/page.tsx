import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ROOM_BOOKING_STATUS_LABELS, ROOM_BOOKING_STATUSES, type BookableRoomView, type RoomBookingStatus, type RoomBookingView } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill, UrlTabs, type Tone } from "@/components/services/bits";
import { BookingForm } from "@/components/services/room-forms";
import { DecisionButtons } from "@/components/staff/r3a-forms";
import { apiGet, flatParams, getMe } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";
import { EditToggle } from "@/components/edit-toggle";
import { EditBookingForm } from "@/components/edit-forms";

export const metadata: Metadata = { title: "Pemesanan ruang" };

const tone = (s: RoomBookingStatus): Tone => (s === "APPROVED" ? "ok" : s === "PENDING" ? "module" : "muted");

async function Content({ searchParams }: PageProps<"/facilities/bookings">) {
  await connection();
  const sp = flatParams(await searchParams);
  const me = await getMe();
  const manager = me.permissions.includes("facilities:manage");
  const mine = !manager || sp.mine === "1";
  const status = (ROOM_BOOKING_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as RoomBookingStatus) : manager && !mine ? "PENDING" : undefined;
  const q = new URLSearchParams({ ...(status ? { status } : {}), ...(mine ? { mine: "1" } : {}) });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [res, rooms] = await Promise.all([apiGet<RoomBookingView[]>(`/facilities/bookings?${q}`), apiGet<BookableRoomView[]>("/facilities/rooms")]);
  const bookable = rooms.ok ? rooms.data.filter((r) => r.bookable) : [];
  const tabs = manager
    ? [
        ...ROOM_BOOKING_STATUSES.map((s) => ({ key: s, label: ROOM_BOOKING_STATUS_LABELS[s], href: `/facilities/bookings?status=${s}` })),
        { key: "mine", label: "Pemesanan saya", href: "/facilities/bookings?mine=1" },
      ]
    : [{ key: "mine", label: "Semua pemesanan saya", href: "/facilities/bookings" }, ...ROOM_BOOKING_STATUSES.map((s) => ({ key: s, label: ROOM_BOOKING_STATUS_LABELS[s], href: `/facilities/bookings?status=${s}` }))];
  const current = manager ? (mine ? "mine" : (status ?? "PENDING")) : (status ?? "mine");
  // Aksi seri cukup ditampilkan sekali, pada kejadian pertama tiap seri di daftar ini.
  const seriesLead = new Set<string>();
  const seenSeries = new Set<string>();
  for (const b of res.ok ? res.data : []) if (b.series && !seenSeries.has(b.series.id)) { seenSeries.add(b.series.id); seriesLead.add(b.id); }
  return (
    <div className="flex flex-col gap-4">
      <Section title="Ajukan pemesanan" description="Benturan dengan pemesanan lain, penutupan ruang, dan jadwal pelajaran diperiksa saat diajukan dan saat disetujui.">
        {bookable.length ? (
          <BookingForm rooms={bookable.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}${r.capacity ? ` (${r.capacity} orang)` : ""}${r.blockedNow ? " · sedang ditutup" : ""}` }))} today={today} canAcademic={manager || me.permissions.includes("curriculum:manage")} />
        ) : (
          <p className="text-sm text-muted-foreground">Belum ada ruang yang dapat dipesan.{manager ? " Tandai ruang di Pengaturan ruang." : ""}</p>
        )}
      </Section>
      <UrlTabs items={tabs} current={current} label="Status pemesanan" />
      {!res.ok ? <ApiErrorState status={res.status} error={res.error} /> : !res.data.length ? <EmptyState title="Tidak ada pemesanan" /> : (
        <ul className="flex flex-col gap-3">
          {res.data.map((b) => (
            <li key={b.id} className="grid gap-3 rounded-2xl border bg-card p-4 text-sm md:grid-cols-[1fr_auto]">
              <div className="flex flex-col gap-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{b.title}</span><StatusPill tone={tone(b.status)}>{ROOM_BOOKING_STATUS_LABELS[b.status]}</StatusPill>
                  {b.category === "ACADEMIC" && <StatusPill tone="warn">Akademik</StatusPill>}
                  {b.series && <StatusPill>Seri mingguan · {b.series.active} aktif</StatusPill>}
                </p>
                <p>{b.room.code} · {b.room.name} · {formatDate(b.date)}, {b.startTime}–{b.endTime}{b.participants ? ` · ${b.participants} orang` : ""}</p>
                <p className="text-xs text-muted-foreground">Diajukan {b.requester.name}, {formatDateTime(b.createdAt)}</p>
                {b.decisionNote && <p className="text-muted-foreground">Catatan: {b.decisionNote}</p>}
                {b.displaces.length > 0 && (
                  <div role="note" className="text-xs">
                    Bila disetujui akan menggeser:
                    <ul className="list-disc pl-5">{b.displaces.map((d) => <li key={d}>{d}</li>)}</ul>
                  </div>
                )}
                {b.conflicts.length > 0 && (
                  <div role="note" className="text-primary">
                    Bentrok saat ini:
                    <ul className="list-disc pl-5">{b.conflicts.map((c) => <li key={c}>{c}</li>)}</ul>
                  </div>
                )}
              </div>
              <div className="flex flex-col items-start gap-2">
                {manager && b.status === "PENDING" && <DecisionButtons path={`/facilities/bookings/${b.id}/decision`} subject={`pemesanan ${b.room.code} "${b.title}"`} />}
                {manager && b.status === "PENDING" && b.series && b.series.active > 1 && seriesLead.has(b.id) && (
                  <EditToggle label="Putuskan seluruh seri"><DecisionButtons path={`/facilities/bookings/series/${b.series.id}/decision`} subject={`semua pertemuan seri "${b.title}" yang menunggu`} /></EditToggle>
                )}
                {b.series && b.series.active > 1 && seriesLead.has(b.id) && (b.requester.id === me.user.id || manager) && (b.status === "PENDING" || b.status === "APPROVED") && (
                  <ActionButton path={`/facilities/bookings/series/${b.series.id}/cancel`} label="Batalkan sisa seri" variant="ghost" confirm={`Batalkan semua pertemuan "${b.title}" yang belum lewat?`} />
                )}
                {(b.status === "PENDING" || b.status === "APPROVED") && (b.requester.id === me.user.id || manager) && (
                  <ActionButton path={`/facilities/bookings/${b.id}/cancel`} label="Batalkan pemesanan" variant="ghost" confirm={`Batalkan pemesanan "${b.title}"?`} />
                )}
              </div>
              {b.status === "PENDING" && b.requester.id === me.user.id && bookable.length > 0 && (
                <div className="md:col-span-2">
                  <EditToggle label="Ubah pemesanan"><EditBookingForm booking={b} rooms={bookable.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))} /></EditToggle>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function BookingsPage(props: PageProps<"/facilities/bookings">) {
  return (
    <>
      <PageHeader title="Pemesanan ruang" description="Pesan ruang untuk rapat, acara, atau kegiatan. Pemesanan berlaku setelah disetujui admin." actions={<LinkButton href="/facilities/agenda" variant="outline">Agenda ruang</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
