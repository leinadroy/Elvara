import type { Metadata } from "next";
import { Suspense } from "react";
import type { GuardianFinance } from "@smart-school/contracts";
import { ChildTabs, resolveChild } from "@/components/attendance/child-picker";
import { TransferConfirmForm, WalletLimitForm } from "@/components/finance/finance-forms";
import { Figure, InvoiceTable, PaymentTable, rupiah, WalletHistory } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { Section } from "@/components/services/bits";
import { apiGet, flatParams } from "@/lib/api-server";

export const metadata: Metadata = { title: "Tagihan anak" };

async function Content({ searchParams }: PageProps<"/guardian/finance">) {
  const sp = flatParams(await searchParams);
  const { children, chosen } = await resolveChild(sp.studentId);
  const res = chosen ? await apiGet<GuardianFinance>(`/finance/portal?studentId=${chosen.studentId}`) : null;
  return (
    <>
      <PageHeader title={chosen ? `Tagihan ${chosen.fullName}` : "Tagihan anak"} description="Tagihan sekolah, pembayaran, konfirmasi transfer, dan saldo kantin." />
      <ChildTabs basePath="/guardian/finance" items={children} chosenId={chosen?.studentId ?? null} />
      {res && !res.ok && (res.status === 403 ? <EmptyState title="Data keuangan belum dibuka" description={res.error.message} /> : <ApiErrorState status={res.status} error={res.error} />)}
      {res?.ok && (() => {
        const d = res.data;
        const open = d.invoices.filter((i) => i.status === "ISSUED" || i.status === "PARTIAL");
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Figure label="Belum dibayar" value={rupiah(d.outstanding)} warn={d.overdue > 0} note={d.overdue ? `${rupiah(d.overdue)} lewat jatuh tempo` : undefined} />
              <Figure label="Saldo" value={rupiah(d.credit)} note="Lebih bayar; dipakai otomatis untuk tagihan berikutnya." />
              <Figure label="Konfirmasi menunggu" value={String(d.payments.filter((p) => p.status === "PENDING").length)} note="Diperiksa tata usaha terhadap mutasi rekening." />
            </div>
            <Section title="Tagihan">
              <InvoiceTable rows={d.invoices} hrefBase="/guardian/finance/invoices" showStudent={false} />
            </Section>
            <Section title="Cara membayar">
              {d.setting.accountNumber ? (
                <p className="text-sm">Transfer ke <strong>{d.setting.bankName}</strong> {d.setting.accountNumber} a.n. {d.setting.accountHolder}.</p>
              ) : <p className="text-sm text-muted-foreground">Rekening sekolah belum diisi. Hubungi tata usaha.</p>}
              {d.setting.instructions && <p className="whitespace-pre-line text-sm text-muted-foreground">{d.setting.instructions}</p>}
              <p className="text-sm text-muted-foreground">Pembayaran tunai dilakukan di tata usaha dan langsung mendapat kuitansi.</p>
            </Section>
            {open.length > 0 && (
              <Section title="Konfirmasi transfer" description="Kirim setelah transfer berhasil. Dana dihitung diterima setelah tata usaha memverifikasinya.">
                <TransferConfirmForm studentId={d.student.id} invoices={open} />
              </Section>
            )}
            <Section id="saldo-kantin" title="Saldo kantin" description="Uang jajan prabayar untuk memesan di kantin. Terpisah dari saldo tagihan dan tidak dipakai untuk membayar tagihan sekolah.">
              <div className="grid gap-3 sm:grid-cols-3">
                <Figure label="Saldo kantin" value={rupiah(d.wallet.balance)} note={d.wallet.pendingTopups ? `${rupiah(d.wallet.pendingTopups)} menunggu verifikasi` : undefined} />
                <Figure label="Terpakai hari ini" value={rupiah(d.wallet.spentToday)} note="Dari pesanan yang dibuat anak sendiri." />
                <Figure label="Batas harian" value={d.wallet.dailyLimit ? rupiah(d.wallet.dailyLimit) : "Tanpa batas"} />
              </div>
              <details>
                <summary className="cursor-pointer text-sm font-medium">Isi saldo lewat transfer</summary>
                <div className="mt-2 flex flex-col gap-2">
                  <p className="text-sm text-muted-foreground">Transfer ke rekening sekolah seperti pembayaran tagihan, lalu kirim konfirmasi ini. Saldo bertambah setelah tata usaha memverifikasi. Isi tunai bisa di tata usaha.</p>
                  <TransferConfirmForm studentId={d.student.id} invoices={[]} topup />
                </div>
              </details>
              <details>
                <summary className="cursor-pointer text-sm font-medium">Atur batas jajan harian</summary>
                <div className="mt-2"><WalletLimitForm studentId={d.student.id} dailyLimit={d.wallet.dailyLimit} /></div>
              </details>
              <h3 className="text-sm font-medium">Mutasi terbaru</h3>
              <WalletHistory wallet={d.wallet} />
              <ScrollToHash />
            </Section>
            <Section title="Riwayat pembayaran">
              <PaymentTable rows={d.payments} hrefBase="/guardian/finance/payments" showStudent={false} guardian />
            </Section>
          </div>
        );
      })()}
    </>
  );
}

export default function Page(props: PageProps<"/guardian/finance">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
