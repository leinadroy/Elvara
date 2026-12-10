import Link from "next/link";
import type { ReactNode } from "react";
import {
  ALLERGEN_LABELS,
  CANTEEN_ORDER_STATUS_LABELS,
  MENU_CATEGORY_LABELS,
  MENU_CATEGORIES,
  type CanteenOrderStatus,
  type CanteenOrderView,
  type MenuCategory,
  type MyCanteen,
  type TodayMenu,
} from "@smart-school/contracts";
import { ApiErrorState, EmptyState } from "@/components/page-states";
import { rupiah, Section, StatusPill, type Tone } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";
import { CancelOwnOrder, OrderForm } from "./canteen-forms";
import { MenuPhoto } from "./menu-photo";

const TONE: Record<CanteenOrderStatus, Tone> = { PLACED: "module", READY: "warn", PICKED_UP: "ok", CANCELLED: "muted", NOT_PICKED_UP: "bad" };

export function OrderStatus({ status }: { status: CanteenOrderStatus }) {
  return <StatusPill tone={TONE[status]}>{CANTEEN_ORDER_STATUS_LABELS[status]}</StatusPill>;
}

export function OrderCard({ o, actions, showStudent = false }: { o: CanteenOrderView; actions?: ReactNode; showStudent?: boolean }) {
  return (
    <li className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-2xl font-bold tabular-nums">{o.number}</span>
          {showStudent && <span className="text-base font-medium">{o.student.fullName}{o.student.classGroup ? ` · ${o.student.classGroup}` : ""}</span>}
          <span className="text-sm text-muted-foreground">{o.tenant.name} · {o.window.name} ({o.window.pickupStart}–{o.window.pickupEnd}) · {o.date}</span>
        </div>
        <OrderStatus status={o.status} />
      </div>
      <ul className="text-base">
        {o.lines.map((l) => <li key={l.name}>{l.quantity}× {l.name} <span className="text-sm text-muted-foreground">@ {rupiah(l.unitPrice)}</span></li>)}
      </ul>
      <p className="text-sm">
        Total <strong>{rupiah(o.total)}</strong> ·{" "}
        {o.paymentMethod === "WALLET" ? (o.status === "CANCELLED" ? "dibayar dengan saldo, saldo dikembalikan" : <strong className="text-emerald-700">lunas dengan saldo, jangan tagih tunai</strong>) : "bayar tunai"}
        {o.byGuardian ? " · dipesan wali" : ""}
      </p>
      {o.cancelReason && <p className="text-sm text-muted-foreground">Alasan batal: {o.cancelReason}</p>}
      {actions}
    </li>
  );
}

/** Menu hari ini, per kios dan kategori, alergen sebagai teks (FR-36.6). Filter di URL. */
export function MenuBoard({ menu, basePath, tenant, category, keep = {} }: { menu: TodayMenu; basePath: string; tenant?: string; category?: string; keep?: Record<string, string | undefined> }) {
  const cat = (MENU_CATEGORIES as readonly string[]).includes(category ?? "") ? (category as MenuCategory) : undefined;
  const tenants = menu.tenants.filter((t) => !tenant || t.id === tenant);
  const link = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ ...keep, tenant, category: cat, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `${basePath}${q.size ? `?${q}` : ""}`;
  };
  return (
    <div className="flex flex-col gap-3">
      <nav aria-label="Saring menu" className="flex flex-wrap gap-2 text-sm">
        <Link href={link({ category: undefined })} aria-current={!cat ? "page" : undefined} className={`rounded-full border px-3 py-1 ${!cat ? "border-primary bg-primary text-primary-foreground" : ""}`}>Semua</Link>
        {MENU_CATEGORIES.map((c) => <Link key={c} href={link({ category: c })} aria-current={cat === c ? "page" : undefined} className={`rounded-full border px-3 py-1 ${cat === c ? "border-primary bg-primary text-primary-foreground" : ""}`}>{MENU_CATEGORY_LABELS[c]}</Link>)}
        {menu.tenants.length > 1 && menu.tenants.map((t) => <Link key={t.id} href={link({ tenant: tenant === t.id ? undefined : t.id })} aria-current={tenant === t.id ? "page" : undefined} className={`rounded-full border px-3 py-1 ${tenant === t.id ? "border-primary bg-accent" : ""}`}>{t.name}</Link>)}
      </nav>
      {!tenants.length ? <EmptyState title="Belum ada kios yang buka" /> : tenants.map((t) => {
        const items = t.items.filter((i) => !cat || i.category === cat);
        return (
          <section key={t.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4" aria-label={t.name}>
            <h3 className="font-semibold">{t.name}{t.location ? <span className="text-sm font-normal text-muted-foreground"> · {t.location}</span> : null}</h3>
            {items.length ? (
              <ul className="divide-y">
                {items.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                    <MenuPhoto item={i} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={i.soldOutToday ? "text-muted-foreground line-through" : "font-medium"}>{i.name}</span>
                      <span className="text-xs text-muted-foreground">{MENU_CATEGORY_LABELS[i.category]}{i.description ? ` · ${i.description}` : ""}</span>
                      <span className="text-xs">{i.allergens.length ? `Mengandung: ${i.allergens.map((a) => ALLERGEN_LABELS[a]).join(", ")}` : "Tanpa label alergen"}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums">{rupiah(i.price)}</span>
                      {i.soldOutToday && <StatusPill tone="muted">Habis</StatusPill>}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Tidak ada menu pada kategori ini.</p>}
          </section>
        );
      })}
    </div>
  );
}

/** Halaman kantin siswa dan wali: pesan, pesanan hari ini, riwayat 14 hari, menu. */
export async function MyCanteenPage({ studentId, basePath, tenant, category }: { studentId?: string; basePath: string; tenant?: string; category?: string }) {
  const res = await apiGet<MyCanteen>(`/canteen/mine${studentId ? `?studentId=${studentId}` : ""}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { menu, orders, student, wallet } = res.data;
  const today = orders.filter((o) => o.date === menu.date);
  const past = orders.filter((o) => o.date !== menu.date);
  return (
    <div className="flex flex-col gap-5">
      {today.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="hari-ini">
          <h2 id="hari-ini" className="font-semibold">Pesanan hari ini</h2>
          <ul className="flex flex-col gap-2">{today.map((o) => <OrderCard key={o.id} o={o} actions={o.canCancel ? <div><CancelOwnOrder id={o.id} /></div> : null} />)}</ul>
        </section>
      )}
      <Section title={`Pesan untuk ${student.fullName}`} description={`Menu ${menu.date}. Pesanan diambil di kios pada jam ambil yang dipilih.`}>
        {wallet && (
          <p className="mb-3 text-sm text-muted-foreground">
            Saldo kantin <strong className="text-foreground">{rupiah(wallet.balance)}</strong>.{" "}
            {basePath.startsWith("/guardian") ? (
              <Link href={`/guardian/finance${studentId ? `?studentId=${studentId}` : ""}#saldo-kantin`} className="underline">Isi saldo atau atur batas harian</Link>
            ) : (
              "Minta orang tua mengisi saldo lewat menu Tagihan anak."
            )}
          </p>
        )}
        <OrderForm menu={menu} studentId={studentId} wallet={wallet} />
      </Section>
      <section className="flex flex-col gap-2" aria-labelledby="menu-hari-ini">
        <h2 id="menu-hari-ini" className="font-semibold">Menu hari ini</h2>
        <MenuBoard menu={menu} basePath={basePath} tenant={tenant} category={category} keep={{ studentId }} />
      </section>
      <section className="flex flex-col gap-2" aria-labelledby="riwayat">
        <h2 id="riwayat" className="font-semibold">Riwayat 14 hari</h2>
        {past.length ? <ul className="flex flex-col gap-2">{past.map((o) => <OrderCard key={o.id} o={o} />)}</ul> : <EmptyState title="Belum ada pesanan sebelumnya" />}
      </section>
    </div>
  );
}
