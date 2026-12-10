import type { Metadata } from "next";
import { Suspense } from "react";
import { DISCOUNT_KIND_LABELS, type FeeItemView, type StudentAccount } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { DiscountForm, RecordPaymentForm, SingleInvoiceForm, WalletLimitForm } from "@/components/finance/finance-forms";
import { DiscountStatusPill, Figure, InvoiceTable, PaymentTable, RefundStatusPill, rupiah, WalletHistory } from "@/components/finance/finance-views";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { Section } from "@/components/services/bits";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Rekening siswa" };

async function Content({ params }: PageProps<"/finance/students/[id]">) {
  const { id } = await params;
  const [me, res, items] = await Promise.all([getMe(), apiGet<StudentAccount>(`/finance/students/${id}`), apiGet<FeeItemView[]>("/finance/fee-items")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const a = res.data;
  const canManage = me.permissions.includes("finance:manage");
  const open = a.invoices.filter((i) => i.status === "ISSUED" || i.status === "PARTIAL");
  const feeItems = items.ok ? items.data : [];
  return (
    <>
      <PageHeader title={a.student.fullName} description={`NIS ${a.student.nis} · ${a.student.classCode ?? "tanpa rombel aktif"}`} back={{ href: "/finance/students", label: "Rekening siswa" }} />
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Figure label="Sisa tagihan" value={rupiah(a.outstanding)} warn={a.overdue > 0} note={a.overdue ? `${rupiah(a.overdue)} lewat jatuh tempo` : undefined} />
          <Figure label="Saldo" value={rupiah(a.credit)} note="Lebih bayar yang belum dipakai." />
          <Figure label="Konfirmasi menunggu" value={rupiah(a.pending)} note="Belum dihitung sebagai dana diterima." />
          <Figure label="Wali dengan akses keuangan" value={String(a.guardians.filter((g) => g.canViewFinance).length)} note={a.guardians.map((g) => `${g.fullName}${g.canViewFinance ? "" : " (belum dibuka)"}`).join(", ") || "Belum ada wali terverifikasi"} />
        </div>
        {canManage && (
          <Section title="Catat pembayaran" description="Tunai atau transfer yang sudah terlihat di mutasi. Langsung terkonfirmasi dan mendapat nomor kuitansi.">
            <RecordPaymentForm studentId={a.student.id} openInvoices={open} />
          </Section>
        )}
        <Section title="Tagihan" actions={canManage && a.credit > 0 && open.length > 0 ? <ActionButton path={`/finance/students/${a.student.id}/apply-credit`} label="Pakai saldo untuk tagihan" /> : undefined}>
          <InvoiceTable rows={a.invoices} showStudent={false} />
        </Section>
        <Section title="Pembayaran">
          <PaymentTable rows={a.payments} showStudent={false} />
        </Section>
        <Section id="saldo-kantin" title={`Saldo kantin · ${rupiah(a.wallet.balance)}`} description={`Isi saldo dicatat lewat Catat pembayaran dengan pilihan "Isi saldo kantin". ${a.wallet.dailyLimit ? `Batas harian ${rupiah(a.wallet.dailyLimit)}.` : "Tanpa batas harian."}${a.wallet.pendingTopups ? ` ${rupiah(a.wallet.pendingTopups)} menunggu verifikasi.` : ""}`}>
          <WalletHistory wallet={a.wallet} paymentHref={(pid) => `/finance/payments/${pid}`} />
          <ScrollToHash />
          {canManage && <details><summary className="cursor-pointer text-sm font-medium">Atur batas harian</summary><div className="mt-2"><WalletLimitForm studentId={a.student.id} dailyLimit={a.wallet.dailyLimit} /></div></details>}
        </Section>
        <Section title="Keringanan">
          {a.discounts.length ? (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {a.discounts.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span>{d.kind === "PERCENT" ? `${d.value}%` : rupiah(d.value)} {DISCOUNT_KIND_LABELS[d.kind].toLowerCase()} · {d.feeItem?.name ?? "semua jenis biaya"} · {d.validFrom} s.d. {d.validTo ?? "tanpa batas"}<span className="block text-xs text-muted-foreground">{d.reason}</span></span>
                  <DiscountStatusPill status={d.status} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Tidak ada keringanan.</p>}
          {canManage && <details className="mt-2"><summary className="cursor-pointer text-sm font-medium">Ajukan keringanan</summary><div className="mt-2"><DiscountForm studentId={a.student.id} items={feeItems} /></div></details>}
        </Section>
        {a.refunds.length > 0 && (
          <Section title="Refund">
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {a.refunds.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3"><span>{rupiah(r.amount)} dari {r.payment.number} · {r.reason}</span><RefundStatusPill status={r.status} /></li>
              ))}
            </ul>
          </Section>
        )}
        {canManage && (
          <Section title="Tagihan satuan" description="Untuk biaya di luar rencana, mis. seragam atau pengganti kartu. Keringanan yang berlaku ikut diterapkan.">
            <SingleInvoiceForm studentId={a.student.id} items={feeItems} />
          </Section>
        )}
      </div>
    </>
  );
}

export default function Page(props: PageProps<"/finance/students/[id]">) {
  return <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>;
}
