import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ALLERGEN_LABELS, MENU_CATEGORY_LABELS, MENU_ITEM_STATUS_LABELS, MENU_ITEM_STATUSES, type MenuItemStatus, type MenuItemView, type MyCanteenTenant, type TenantView } from "@smart-school/contracts";
import { EditMenuItem, MenuDecision, MenuItemForm, MenuPhotoControls, SoldOutToggle } from "@/components/canteen/canteen-forms";
import { MenuPhoto } from "@/components/canteen/menu-photo";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { rupiah, Section, StatusPill } from "@/components/services/bits";
import { apiGet, flatParams, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Menu kantin" };

const TONE = { PENDING: "warn", APPROVED: "ok", REJECTED: "bad", HIDDEN: "muted" } as const;

async function Content({ searchParams }: PageProps<"/canteen/menu">) {
  const sp = flatParams(await searchParams);
  const me = await getMe();
  const manager = me.permissions.includes("canteen:manage");
  const status = (MENU_ITEM_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as MenuItemStatus) : undefined;
  if (!manager) {
    const mine = await apiGet<MyCanteenTenant>("/canteen/my-tenant");
    if (mine.ok && mine.data.inactiveReason) return <EmptyState title="Akses kios tidak aktif" description={mine.data.inactiveReason} />;
  }
  const q = new URLSearchParams({ ...(status ? { status } : {}), ...(manager && sp.tenantId ? { tenantId: sp.tenantId } : {}) });
  const [res, tenants] = await Promise.all([apiGet<MenuItemView[]>(`/canteen/items?${q}`), manager ? apiGet<TenantView[]>("/canteen/tenants") : Promise.resolve(null)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const tList = tenants?.ok ? tenants.data : [];
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ status, tenantId: sp.tenantId, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/canteen/menu${p.size ? `?${p}` : ""}`;
  };
  return (
    <div className="flex flex-col gap-4">
      <Section title="Tambah menu" description={manager ? "Menu yang Anda tambahkan langsung tampil." : "Menu baru tampil setelah disetujui koordinator."}>
        <MenuItemForm tenants={manager ? tList.map((t) => ({ id: t.id, name: t.name })) : undefined} />
      </Section>
      <nav aria-label="Saring status" className="flex flex-wrap gap-2 text-sm">
        <Link href={link({ status: undefined })} aria-current={!status ? "page" : undefined} className={`rounded-full border px-3 py-1 ${!status ? "border-primary bg-primary text-primary-foreground" : ""}`}>Semua</Link>
        {MENU_ITEM_STATUSES.map((s) => <Link key={s} href={link({ status: s })} aria-current={status === s ? "page" : undefined} className={`rounded-full border px-3 py-1 ${status === s ? "border-primary bg-primary text-primary-foreground" : ""}`}>{MENU_ITEM_STATUS_LABELS[s]}</Link>)}
        {manager && tList.map((t) => <Link key={t.id} href={link({ tenantId: sp.tenantId === t.id ? undefined : t.id })} aria-current={sp.tenantId === t.id ? "page" : undefined} className={`rounded-full border px-3 py-1 ${sp.tenantId === t.id ? "border-primary bg-accent" : ""}`}>{t.name}</Link>)}
      </nav>
      {!res.data.length ? <EmptyState title="Tidak ada menu" /> : (
        <ul className="flex flex-col gap-2">
          {res.data.map((i) => (
            <li key={i.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <MenuPhoto item={i} size="md" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{i.name} <span className="font-normal text-muted-foreground">· {rupiah(i.price)}</span></span>
                  <span className="text-sm text-muted-foreground">{manager ? `${i.tenant.name} · ` : ""}{MENU_CATEGORY_LABELS[i.category]}{i.description ? ` · ${i.description}` : ""}</span>
                  <span className="text-xs">{i.allergens.length ? `Alergen: ${i.allergens.map((a) => ALLERGEN_LABELS[a]).join(", ")}` : "Tanpa label alergen"}</span>
                  {i.statusNote && <span className="text-xs text-muted-foreground">Catatan koordinator: {i.statusNote}</span>}
                </div>
                <span className="flex flex-wrap gap-1"><StatusPill tone={TONE[i.status]}>{MENU_ITEM_STATUS_LABELS[i.status]}</StatusPill>{i.soldOutToday && <StatusPill tone="muted">Habis hari ini</StatusPill>}</span>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                {i.status === "APPROVED" && <SoldOutToggle item={i} />}
                {manager && <MenuDecision item={i} />}
                <EditMenuItem item={i} />
                <MenuPhotoControls item={i} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/canteen/menu">) {
  return (
    <>
      <PageHeader title="Menu kantin" description="Menu, harga, label alergen, dan ketersediaan hari ini." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
