"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import {
  ALLERGEN_LABELS,
  ALLERGENS,
  CANTEEN_MAX_ITEMS,
  MENU_PHOTO_MAX_MB,
  MENU_CATEGORY_LABELS,
  MenuItemSchema,
  PickupWindowSchema,
  TenantMemberSchema,
  TenantSchema,
  type CanteenOrderView,
  type InvitationCreated,
  type MyCanteen,
  type MenuItemView,
  type PickupWindowView,
  type TenantView,
  type TodayMenu,
} from "@smart-school/contracts";
import { InvitationLink } from "@/components/actions";
import { FileUploadButton } from "@/components/file-upload-button";
import { MenuPhoto } from "./menu-photo";
import { CheckboxField, SelectField, TextField, toOptions } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { apiSend } from "@/lib/api-client";
import { rupiah } from "@/components/services/bits";

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

export function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (method: "POST" | "PUT" | "DELETE", path: string, body: unknown, after?: (data: unknown) => void) =>
    start(async () => {
      setError(null);
      const res = await apiSend(method, path, body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe && fe !== res.error.message ? `${res.error.message} ${fe}` : res.error.message);
      }
      after?.(res.data);
      router.refresh();
    });
  return { pending, error, send, setError };
}

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// ───────────── Pesan (siswa / wali) ─────────────

/** Form pesan dari menu hari ini (FR-37.1). Jumlah dengan tombol besar; total dihitung dari harga yang tampil. */
export function OrderForm({ menu, studentId, wallet = null }: { menu: TodayMenu; studentId?: string; wallet?: MyCanteen["wallet"] }) {
  const openWindows = menu.windows.filter((w) => w.open);
  const [method, setMethod] = useState<"CASH" | "WALLET">(wallet && wallet.balance > 0 ? "WALLET" : "CASH");
  const [windowId, setWindowId] = useState(openWindows[0]?.id ?? "");
  const [tenantId, setTenantId] = useState(menu.tenants[0]?.id ?? "");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<string | null>(null);
  const { pending, error, send } = useSend();
  if (!menu.isSchoolDay) return <p className="text-sm text-muted-foreground">Hari ini bukan hari sekolah; kantin tidak menerima pesanan.</p>;
  if (!openWindows.length) return <p className="text-sm text-muted-foreground">Batas pesan untuk semua jam ambil hari ini sudah lewat.</p>;
  if (!menu.tenants.length) return <p className="text-sm text-muted-foreground">Belum ada kios yang menerima pesanan.</p>;
  const tenant = menu.tenants.find((t) => t.id === tenantId) ?? menu.tenants[0]!;
  const items = tenant.items.filter((i) => !i.soldOutToday);
  const total = Object.values(qty).reduce((s, n) => s + n, 0);
  const amount = tenant.items.reduce((s, i) => s + (qty[i.id] ?? 0) * i.price, 0);
  const set = (id: string, n: number) => setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(CANTEEN_MAX_ITEMS, n)) }));
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setDone(null);
        const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
        send("POST", "/canteen/orders", { studentId, tenantId: tenant.id, windowId, lines, paymentMethod: method, idempotencyKey: key }, (d) => {
          setDone(`Pesanan ${(d as { number?: string }).number ?? ""} tercatat. ${method === "WALLET" ? `${rupiah(amount)} dipotong dari saldo kantin; tinggal ambil di kios.` : "Bayar tunai di kios saat mengambil."}`);
          setQty({});
          setKey(newKey());
        });
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Jam ambil</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {openWindows.map((w) => (
            <label key={w.id} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${windowId === w.id ? "border-primary bg-accent" : ""}`}>
              <input type="radio" name="windowId" value={w.id} checked={windowId === w.id} onChange={() => setWindowId(w.id)} className="size-5 accent-primary" />
              <span className="flex flex-col"><span className="font-medium">{w.name}</span><span className="text-xs text-muted-foreground">Ambil {w.pickupStart}–{w.pickupEnd} · pesan sebelum {w.orderCutoff}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      {menu.tenants.length > 1 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Kios</legend>
          <div className="flex flex-wrap gap-2">
            {menu.tenants.map((t) => (
              <label key={t.id} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 ${tenant.id === t.id ? "border-primary bg-accent" : ""}`}>
                <input type="radio" name="tenantId" value={t.id} checked={tenant.id === t.id} onChange={() => { setTenantId(t.id); setQty({}); }} className="size-5 accent-primary" />
                {t.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <ul className="flex flex-col divide-y rounded-lg border" aria-label={`Menu ${tenant.name}`}>
        {items.length ? items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <MenuPhoto item={i} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{i.name} <span className="text-sm font-normal text-muted-foreground">· {rupiah(i.price)}</span></span>
              <span className="text-xs text-muted-foreground">{MENU_CATEGORY_LABELS[i.category]}{i.allergens.length ? ` · Mengandung: ${i.allergens.map((a) => ALLERGEN_LABELS[a]).join(", ")}` : ""}</span>
            </span>
            <span className="flex items-center gap-2">
              <Button type="button" variant="outline" className="size-11 text-lg" aria-label={`Kurangi ${i.name}`} disabled={!qty[i.id]} onClick={() => set(i.id, (qty[i.id] ?? 0) - 1)}>−</Button>
              <span className="w-6 text-center tabular-nums" aria-live="polite">{qty[i.id] ?? 0}</span>
              <Button type="button" variant="outline" className="size-11 text-lg" aria-label={`Tambah ${i.name}`} disabled={total >= CANTEEN_MAX_ITEMS} onClick={() => set(i.id, (qty[i.id] ?? 0) + 1)}>+</Button>
            </span>
          </li>
        )) : <li className="p-3 text-sm text-muted-foreground">Semua menu kios ini habis hari ini.</li>}
      </ul>
      {tenant.items.some((i) => i.soldOutToday) && <p className="text-xs text-muted-foreground">Habis hari ini: {tenant.items.filter((i) => i.soldOutToday).map((i) => i.name).join(", ")}</p>}
      {wallet && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Cara bayar</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${method === "WALLET" ? "border-primary bg-accent" : ""}`}>
              <input type="radio" name="paymentMethod" value="WALLET" checked={method === "WALLET"} onChange={() => setMethod("WALLET")} className="size-5 accent-primary" />
              <span className="flex flex-col">
                <span className="font-medium">Saldo kantin · {rupiah(wallet.balance)}</span>
                <span className="text-xs text-muted-foreground">
                  {wallet.limitApplies && wallet.dailyLimit ? `Batas harian ${rupiah(wallet.dailyLimit)}, terpakai ${rupiah(wallet.spentToday)}` : "Dipotong saat memesan; kembali bila pesanan dibatalkan."}
                </span>
              </span>
            </label>
            <label className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${method === "CASH" ? "border-primary bg-accent" : ""}`}>
              <input type="radio" name="paymentMethod" value="CASH" checked={method === "CASH"} onChange={() => setMethod("CASH")} className="size-5 accent-primary" />
              <span className="font-medium">Tunai di kios saat mengambil</span>
            </label>
          </div>
          {method === "WALLET" && amount > wallet.balance && <p className="text-sm text-destructive">Saldo tidak cukup untuk pesanan ini. Kurangi item atau pilih bayar tunai.</p>}
        </fieldset>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="h-11 px-5" disabled={pending || total === 0 || !windowId || (method === "WALLET" && !!wallet && amount > wallet.balance)}>{pending ? "Memesan…" : `Pesan ${total ? `${total} item · ${rupiah(amount)}` : ""}`}</Button>
        <span className="text-xs text-muted-foreground">Maks. {CANTEEN_MAX_ITEMS} item. {method === "WALLET" ? "Dibayar dengan saldo kantin." : "Bayar tunai saat mengambil."}</span>
      </div>
      <ErrorText error={error} />
      {done && <p role="status" className="rounded-lg border border-primary/40 bg-accent p-3 text-sm">{done}</p>}
    </form>
  );
}

export function CancelOwnOrder({ id }: { id: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="flex flex-col gap-1">
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => send("POST", `/canteen/orders/${id}/cancel`, {})}>{pending ? "Membatalkan…" : "Batalkan pesanan"}</Button>
      <ErrorText error={error} />
    </span>
  );
}

// ───────────── Antrean kios ─────────────

/** Aksi pesanan di antrean (FR-37.4): tombol besar untuk tablet. */
export function QueueActions({ order }: { order: CanteenOrderView }) {
  const { pending, error, send } = useSend();
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState("");
  if (order.status !== "PLACED" && order.status !== "READY") return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {order.status === "PLACED" && <Button type="button" className="h-12 min-w-28 text-base" disabled={pending} onClick={() => send("POST", `/canteen/orders/${order.id}/progress`, { status: "READY" })}>Siap</Button>}
        <Button type="button" variant={order.status === "READY" ? "default" : "outline"} className="h-12 min-w-28 text-base" disabled={pending} onClick={() => send("POST", `/canteen/orders/${order.id}/progress`, { status: "PICKED_UP" })}>Diambil</Button>
        {!cancel && <Button type="button" variant="ghost" className="h-12" onClick={() => setCancel(true)}>Batalkan</Button>}
      </div>
      {cancel && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send("POST", `/canteen/orders/${order.id}/cancel`, { reason: reason.trim() }, () => setCancel(false)); }}>
          <label className="flex flex-col gap-1 text-sm">
            Alasan pembatalan (dikirim ke pemesan)
            <input required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="h-11 w-72 max-w-full rounded-lg border bg-background px-3 text-base" placeholder="mis. menu habis" />
          </label>
          <Button type="submit" className="h-11" disabled={pending}>Batalkan pesanan</Button>
          <Button type="button" variant="ghost" className="h-11" onClick={() => setCancel(false)}>Tutup</Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

// ───────────── Menu ─────────────

function AllergenFields({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="flex flex-col gap-1 sm:col-span-2">
      <legend className="text-sm font-medium">Label alergen</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {ALLERGENS.map((a) => (
          <label key={a} className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={value.includes(a)} onChange={(e) => onChange(e.target.checked ? [...value, a] : value.filter((x) => x !== a))} className="size-5 accent-primary" />
            {ALLERGEN_LABELS[a]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function MenuItemForm({ tenants, item, onDone }: { tenants?: { id: string; name: string }[]; item?: MenuItemView; onDone?: () => void }) {
  const [allergens, setAllergens] = useState<string[]>(item?.allergens ?? []);
  return (
    <InlineForm
      method={item ? "PUT" : "POST"}
      path={item ? `/canteen/items/${item.id}` : "/canteen/items"}
      schema={MenuItemSchema}
      submitLabel={item ? "Simpan menu" : "Tambah menu"}
      resetOnSuccess={!item}
      cancelable={!!item || undefined}
      onCancel={onDone}
      onSuccess={() => { if (!item) setAllergens([]); onDone?.(); }}
      transform={(v) => ({ ...v, allergens, price: v.price === null ? undefined : Number(v.price), ...(item ? { version: item.version } : {}) })}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      fields={(errors) => (
        <>
          {tenants && !item && <SelectField name="tenantId" label="Kios" required errors={errors} options={tenants.map((t) => ({ value: t.id, label: t.name }))} placeholder="Pilih kios" />}
          <TextField name="name" label="Nama menu" required errors={errors} defaultValue={item?.name} />
          <SelectField name="category" label="Kategori" required errors={errors} defaultValue={item?.category} options={toOptions(MENU_CATEGORY_LABELS)} placeholder="Pilih" />
          <TextField name="price" label="Harga (Rp)" required inputMode="numeric" errors={errors} defaultValue={item?.price} />
          <TextField name="description" label="Uraian singkat" errors={errors} defaultValue={item?.description} />
          <AllergenFields value={allergens} onChange={setAllergens} />
        </>
      )}
    />
  );
}

export function EditMenuItem({ item }: { item: MenuItemView }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>Ubah</Button>;
  return <div className="w-full rounded-lg border p-3"><MenuItemForm item={item} onDone={() => setOpen(false)} /></div>;
}

/** Foto menu (opsional): unggah, ganti, atau hapus. Foto tidak perlu persetujuan ulang. */
export function MenuPhotoControls({ item }: { item: MenuItemView }) {
  const { pending, error, send } = useSend();
  return (
    <span className="flex flex-col gap-1">
      <FileUploadButton path={`/canteen/items/${item.id}/photo`} label={item.photoUrl ? "Ganti foto" : "Unggah foto"} accept=".jpg,.jpeg,.png,image/jpeg,image/png" maxMb={MENU_PHOTO_MAX_MB} hint={`Foto menu JPG atau PNG, maks. ${MENU_PHOTO_MAX_MB} MB.`} />
      {item.photoUrl && <Button type="button" variant="ghost" size="xs" className="self-start" disabled={pending} onClick={() => send("DELETE", `/canteen/items/${item.id}/photo`, undefined)}>Hapus foto</Button>}
      <ErrorText error={error} />
    </span>
  );
}

/** Tersedia/habis hari ini dengan satu ketukan (FR-36.5). */
export function SoldOutToggle({ item }: { item: MenuItemView }) {
  const { pending, error, send } = useSend();
  return (
    <span className="flex flex-col gap-1">
      <Button type="button" variant={item.soldOutToday ? "default" : "outline"} className="h-11 min-w-32" disabled={pending} aria-pressed={item.soldOutToday} onClick={() => send("PUT", `/canteen/items/${item.id}/sold-out`, { soldOut: !item.soldOutToday })}>
        {item.soldOutToday ? "Habis · tandai tersedia" : "Tandai habis"}
      </Button>
      <ErrorText error={error} />
    </span>
  );
}

/** Keputusan koordinator atas menu (setujui, tolak, sembunyikan, tampilkan). */
export function MenuDecision({ item }: { item: MenuItemView }) {
  const { pending, error, send } = useSend();
  const [ask, setAsk] = useState<"REJECT" | "HIDE" | null>(null);
  const [note, setNote] = useState("");
  const go = (decision: string, n?: string) => send("POST", `/canteen/items/${item.id}/decision`, { decision, note: n ?? null }, () => { setAsk(null); setNote(""); });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {(item.status === "PENDING" || item.status === "REJECTED") && <Button type="button" size="sm" disabled={pending} onClick={() => go("APPROVE")}>Setujui</Button>}
        {item.status === "PENDING" && <Button type="button" size="sm" variant="outline" onClick={() => setAsk("REJECT")}>Tolak</Button>}
        {item.status === "APPROVED" && <Button type="button" size="sm" variant="outline" onClick={() => setAsk("HIDE")}>Sembunyikan</Button>}
        {item.status === "HIDDEN" && <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => go("SHOW")}>Tampilkan lagi</Button>}
      </div>
      {ask && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); go(ask, note.trim()); }}>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Alasan (dikirim ke kios)
            <input required minLength={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className="h-9 w-64 rounded-md border bg-background px-2 text-sm text-foreground" />
          </label>
          <Button type="submit" size="sm" disabled={pending}>{ask === "REJECT" ? "Tolak menu" : "Sembunyikan menu"}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsk(null)}>Tutup</Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

// ───────────── Kios, pengelola, jam ambil ─────────────

export function TenantForm({ tenant, onDone }: { tenant?: TenantView; onDone?: () => void }) {
  return (
    <InlineForm
      method={tenant ? "PUT" : "POST"}
      path={tenant ? `/canteen/tenants/${tenant.id}` : "/canteen/tenants"}
      schema={TenantSchema}
      submitLabel={tenant ? "Simpan kios" : "Tambah kios"}
      booleans={["isActive"]}
      resetOnSuccess={!tenant}
      cancelable={!!tenant || undefined}
      onCancel={onDone}
      onSuccess={() => onDone?.()}
      fields={(errors) => (
        <>
          <TextField name="name" label="Nama kios" required errors={errors} defaultValue={tenant?.name} />
          <TextField name="code" label="Kode (1–3 huruf)" required errors={errors} defaultValue={tenant?.code} description="Awalan nomor pesanan, mis. A-017." />
          <TextField name="location" label="Lokasi" errors={errors} defaultValue={tenant?.location} />
          <TextField name="contactName" label="Kontak kerja" errors={errors} defaultValue={tenant?.contactName} />
          <TextField name="contactPhone" label="Telepon kerja" type="tel" errors={errors} defaultValue={tenant?.contactPhone} />
          <TextField name="contractFrom" label="Kerja sama mulai" type="date" required errors={errors} defaultValue={tenant?.contractFrom} />
          <TextField name="contractUntil" label="Kerja sama sampai" type="date" errors={errors} defaultValue={tenant?.contractUntil} />
          <CheckboxField name="isActive" label="Aktif" defaultChecked={tenant?.isActive ?? true} />
        </>
      )}
    />
  );
}

export function EditTenant({ tenant }: { tenant: TenantView }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>Ubah kios</Button>;
  return <div className="w-full rounded-lg border p-3"><TenantForm tenant={tenant} onDone={() => setOpen(false)} /></div>;
}

export function MemberInvite({ tenantId }: { tenantId: string }) {
  const [invitation, setInvitation] = useState<InvitationCreated | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <InlineForm<InvitationCreated>
        path={`/canteen/tenants/${tenantId}/members`}
        schema={TenantMemberSchema}
        submitLabel="Undang pengelola"
        onSuccess={(d) => setInvitation(d)}
        className="grid gap-3 sm:grid-cols-3"
        fields={(errors) => (
          <>
            <TextField name="fullName" label="Nama pengelola" required errors={errors} />
            <TextField name="email" label="Email" type="email" required errors={errors} />
            <TextField name="phone" label="Telepon" type="tel" errors={errors} />
          </>
        )}
      />
      {invitation && <InvitationLink invitation={invitation} onClose={() => setInvitation(null)} />}
    </div>
  );
}

export function MemberActions({ member }: { member: TenantView["members"][number] }) {
  const { pending, error, send } = useSend();
  const [invitation, setInvitation] = useState<InvitationCreated | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-2">
        {member.isActive && member.account !== "ACTIVE" && <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => send("POST", `/canteen/members/${member.id}/reinvite`, undefined, (d) => setInvitation(d as InvitationCreated))}>Undang ulang</Button>}
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => send("PUT", `/canteen/members/${member.id}/active`, { isActive: !member.isActive })}>{member.isActive ? "Cabut akses" : "Pulihkan akses"}</Button>
      </div>
      {invitation && <InvitationLink invitation={invitation} onClose={() => setInvitation(null)} />}
      <ErrorText error={error} />
    </div>
  );
}

export function WindowForm({ window, onDone }: { window?: PickupWindowView; onDone?: () => void }) {
  return (
    <InlineForm
      method={window ? "PUT" : "POST"}
      path={window ? `/canteen/windows/${window.id}` : "/canteen/windows"}
      schema={PickupWindowSchema}
      submitLabel={window ? "Simpan" : "Tambah jam ambil"}
      booleans={["isActive"]}
      resetOnSuccess={!window}
      cancelable={!!window || undefined}
      onCancel={onDone}
      onSuccess={() => onDone?.()}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
      fields={(errors) => (
        <>
          <TextField name="name" label="Nama" required errors={errors} defaultValue={window?.name} placeholder="Istirahat 1" />
          <TextField name="orderCutoff" label="Batas pesan" type="time" required errors={errors} defaultValue={window?.orderCutoff} />
          <TextField name="pickupStart" label="Ambil mulai" type="time" required errors={errors} defaultValue={window?.pickupStart} />
          <TextField name="pickupEnd" label="Ambil selesai" type="time" required errors={errors} defaultValue={window?.pickupEnd} />
          <CheckboxField name="isActive" label="Aktif" defaultChecked={window?.isActive ?? true} />
        </>
      )}
    />
  );
}

export function EditWindow({ window }: { window: PickupWindowView }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!open) return <Button type="button" variant="ghost" size="sm" aria-describedby={id} onClick={() => setOpen(true)}>Ubah<span id={id} className="sr-only"> {window.name}</span></Button>;
  return <div className="w-full rounded-lg border p-3"><WindowForm window={window} onDone={() => setOpen(false)} /></div>;
}
