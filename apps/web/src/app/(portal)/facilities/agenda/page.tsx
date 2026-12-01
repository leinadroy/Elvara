import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { RoomAgenda, RoomAgendaItem } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { StatusPill } from "@/components/services/bits";
import { weekdayOf } from "@/components/staff/r3a-bits";
import { apiGet, flatParams } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Agenda ruang" };

const KIND: Record<RoomAgendaItem["kind"], { label: string; tone: "ok" | "bad" | "muted" }> = {
  BOOKING: { label: "Dipesan", tone: "ok" },
  BLOCK: { label: "Ditutup", tone: "bad" },
  LESSON: { label: "Pelajaran", tone: "muted" },
};

const shift = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function Content({ searchParams }: PageProps<"/facilities/agenda">) {
  const sp = flatParams(await searchParams);
  const q = new URLSearchParams({ ...(sp.from ? { from: sp.from } : {}), ...(sp.roomId ? { roomId: sp.roomId } : {}) });
  const res = await apiGet<RoomAgenda>(`/facilities/agenda?${q}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { from, to, rooms, items } = res.data;
  const nav = (f: string) => `/facilities/agenda?${new URLSearchParams({ from: f, ...(sp.roomId ? { roomId: sp.roomId } : {}) })}`;
  const days: string[] = [];
  for (let d = from; d <= to; d = shift(d, 1)) days.push(d);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link href={nav(shift(from, -7))} className="text-primary underline">Pekan sebelumnya</Link>
        <span className="font-medium">{formatDate(from)} – {formatDate(to)}</span>
        <Link href={nav(shift(from, 7))} className="text-primary underline">Pekan berikutnya</Link>
      </div>
      <nav aria-label="Ruang" className="flex flex-wrap gap-2 text-sm">
        <Link href={`/facilities/agenda?from=${from}`} aria-current={!sp.roomId ? "page" : undefined} className={!sp.roomId ? "font-semibold underline" : "text-primary underline"}>Semua ruang yang dapat dipesan</Link>
        {rooms.length === 1 && sp.roomId && <span className="font-semibold">{rooms[0]!.code} · {rooms[0]!.name}</span>}
        {!sp.roomId && rooms.map((r) => <Link key={r.id} href={`/facilities/agenda?from=${from}&roomId=${r.id}`} className="text-primary underline">{r.code}</Link>)}
      </nav>
      {!rooms.length ? <EmptyState title="Belum ada ruang yang dapat dipesan" /> : (
        <div className="flex flex-col gap-3">
          {days.map((day) => {
            const list = items.filter((i) => i.date === day);
            return (
              <section key={day} className="rounded-2xl border bg-card p-3">
                <h2 className="text-sm font-semibold">{weekdayOf(day)}, {formatDate(day)}</h2>
                {!list.length ? <p className="text-xs text-muted-foreground">Kosong.</p> : (
                  <ul className="mt-2 divide-y text-sm">
                    {list.map((i, idx) => (
                      <li key={`${i.roomId}-${i.startTime}-${idx}`} className="flex flex-wrap items-center gap-2 py-1.5">
                        <span className="w-24 tabular-nums text-muted-foreground">{i.startTime}–{i.endTime}</span>
                        <span className="font-medium">{rooms.find((r) => r.id === i.roomId)?.code}</span>
                        <StatusPill tone={KIND[i.kind].tone}>{KIND[i.kind].label}</StatusPill>
                        <span>{i.label}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AgendaPage(props: PageProps<"/facilities/agenda">) {
  return (
    <>
      <PageHeader title="Agenda ruang" description="Pemesanan disetujui, penutupan, dan jadwal pelajaran per pekan." actions={<LinkButton href="/facilities/bookings">Pesan ruang</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={7} />}><Content {...props} /></Suspense>
    </>
  );
}
