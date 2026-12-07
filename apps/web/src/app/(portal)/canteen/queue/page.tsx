import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CANTEEN_ORDER_STATUS_LABELS, type CanteenQueue, type MyCanteenTenant, type TenantView } from "@smart-school/contracts";
import { QueueActions } from "@/components/canteen/canteen-forms";
import { OrderCard } from "@/components/canteen/canteen-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, flatParams, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Antrean pesanan" };

const ORDER = ["PLACED", "READY", "PICKED_UP", "NOT_PICKED_UP", "CANCELLED"] as const;

/** Antrean kios per jam ambil (FR-37.4), tampilan besar untuk tablet 768 px. */
async function Content({ searchParams }: PageProps<"/canteen/queue">) {
  const sp = flatParams(await searchParams);
  const me = await getMe();
  const manager = me.permissions.includes("canteen:manage");
  let tenantId = sp.tenantId;
  let tenants: TenantView[] = [];
  if (manager) {
    const t = await apiGet<TenantView[]>("/canteen/tenants");
    tenants = t.ok ? t.data : [];
    tenantId ??= tenants.find((x) => x.activeToday)?.id ?? tenants[0]?.id;
    if (!tenantId) return <EmptyState title="Belum ada kios" description="Tambahkan kios di menu Kios kantin." />;
  } else {
    const mine = await apiGet<MyCanteenTenant>("/canteen/my-tenant");
    if (mine.ok && mine.data.inactiveReason) return <EmptyState title="Akses kios tidak aktif" description={mine.data.inactiveReason} />;
  }
  const q = new URLSearchParams({ ...(tenantId ? { tenantId } : {}), ...(sp.windowId ? { windowId: sp.windowId } : {}), ...(sp.date ? { date: sp.date } : {}) });
  const res = await apiGet<CanteenQueue>(`/canteen/queue?${q}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  const href = (patch: Record<string, string>) => `/canteen/queue?${new URLSearchParams({ ...(tenantId && manager ? { tenantId } : {}), ...(d.window ? { windowId: d.window.id } : {}), ...patch })}`;
  const groups = ORDER.map((s) => ({ s, list: d.orders.filter((o) => o.status === s) })).filter((g) => g.list.length);
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      {manager && tenants.length > 1 && (
        <nav aria-label="Pilih kios" className="flex flex-wrap gap-2">
          {tenants.map((t) => <Link key={t.id} href={`/canteen/queue?tenantId=${t.id}`} aria-current={t.id === d.tenant.id ? "page" : undefined} className={`rounded-full border px-3 py-1.5 text-sm ${t.id === d.tenant.id ? "border-primary bg-primary text-primary-foreground" : ""}`}>{t.name}</Link>)}
        </nav>
      )}
      <nav aria-label="Pilih jam ambil" className="flex flex-wrap gap-2">
        {d.windows.filter((w) => w.isActive).map((w) => (
          <Link key={w.id} href={href({ windowId: w.id })} aria-current={w.id === d.window?.id ? "page" : undefined} className={`flex min-h-12 flex-col justify-center rounded-xl border px-4 ${w.id === d.window?.id ? "border-primary bg-accent" : ""}`}>
            <span className="font-semibold">{w.name}</span>
            <span className="text-xs text-muted-foreground">Ambil {w.pickupStart}–{w.pickupEnd}</span>
          </Link>
        ))}
      </nav>
      <ul className="grid grid-cols-3 gap-2 text-center" aria-label="Ringkasan antrean">
        <li className="rounded-xl border bg-card p-3"><p className="text-3xl font-bold tabular-nums">{d.counts.PLACED}</p><p className="text-sm">Menunggu</p></li>
        <li className="rounded-xl border bg-card p-3"><p className="text-3xl font-bold tabular-nums">{d.counts.READY}</p><p className="text-sm">Siap</p></li>
        <li className="rounded-xl border bg-card p-3"><p className="text-3xl font-bold tabular-nums">{d.counts.PICKED_UP}</p><p className="text-sm">Diambil</p></li>
      </ul>
      {!d.window ? <EmptyState title="Belum ada jam ambil aktif" /> : !groups.length ? <EmptyState title={`Belum ada pesanan untuk ${d.window.name}`} description={`Kios ${d.tenant.name}, ${d.date}.`} /> : groups.map((g) => (
        <section key={g.s} className="flex flex-col gap-2" aria-labelledby={`grp-${g.s}`}>
          <h2 id={`grp-${g.s}`} className="font-semibold">{CANTEEN_ORDER_STATUS_LABELS[g.s]} ({g.list.length})</h2>
          <ul className="grid gap-3 md:grid-cols-2">{g.list.map((o) => <OrderCard key={o.id} o={o} showStudent actions={<QueueActions order={o} />} />)}</ul>
        </section>
      ))}
    </div>
  );
}

export default function Page(props: PageProps<"/canteen/queue">) {
  return (
    <>
      <PageHeader title="Antrean pesanan" description="Tandai Siap saat pesanan selesai disiapkan, lalu Diambil saat siswa membayar dan mengambilnya." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
