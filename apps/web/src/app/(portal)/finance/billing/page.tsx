import type { Metadata } from "next";
import { Suspense } from "react";
import type { BillingBatchView, FeeItemView, FeePlanView } from "@smart-school/contracts";
import { BillingWizard, TransportBillingWizard } from "@/components/finance/finance-forms";
import { rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Terbitkan tagihan" };

async function Content() {
  const [plans, batches, items] = await Promise.all([apiGet<FeePlanView[]>("/finance/fee-plans"), apiGet<BillingBatchView[]>("/finance/billing/batches"), apiGet<FeeItemView[]>("/finance/fee-items")]);
  if (!plans.ok) return <ApiErrorState status={plans.status} error={plans.error} />;
  const transportItems = items.ok ? items.data.filter((i) => i.category === "TRANSPORT" && i.isActive) : [];
  return (
    <div className="flex flex-col gap-4">
      <Section title="Tagihan massal" description="Sasaran: siswa aktif yang terdaftar di rombel tahun ajaran dan tingkat rencana pada periode itu.">
        <BillingWizard plans={plans.data.map((p) => ({ id: p.id, name: `${p.name} (${p.academicYear.name})`, frequency: p.frequency, amount: p.amount }))} />
      </Section>
      <Section id="antar-jemput" title="Tagihan antar-jemput" description="Per bulan dari pendaftaran antar-jemput: siswa yang ikut minimal satu hari sekolah di bulan itu ditagih tarif penuh rutenya (pulang-pergi atau satu arah).">
        <TransportBillingWizard items={transportItems.map((i) => ({ id: i.id, name: i.name }))} />
      </Section>
      <Section title="Riwayat penerbitan">
        {batches.ok && batches.data.length ? (
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {batches.data.map((b) => (
              <li key={b.id} className="flex flex-wrap justify-between gap-2 p-3">
                <span>{b.plan?.name ?? b.label} · {b.periodLabel} · jatuh tempo {b.dueDate}<span className="block text-xs text-muted-foreground">{b.createdBy}, {formatDateTime(b.createdAt)}</span></span>
                <span className="tabular-nums">{b.invoiceCount} tagihan · {rupiah(b.totalAmount)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Belum ada penerbitan.</p>}
      </Section>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Terbitkan tagihan" description="Pratinjau lalu terbitkan tagihan dari rencana biaya untuk satu periode." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
