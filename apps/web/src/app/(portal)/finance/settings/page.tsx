import type { Metadata } from "next";
import { Suspense } from "react";
import { periodLabel, type FinanceSettingView, type PeriodCloseView } from "@smart-school/contracts";
import { PeriodCloseForm, SettingsForm } from "@/components/finance/finance-forms";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Pengaturan keuangan" };

function lastMonth() {
  const t = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [y, m] = t.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

async function Content() {
  const [me, s, periods] = await Promise.all([getMe(), apiGet<FinanceSettingView>("/finance/settings"), apiGet<PeriodCloseView[]>("/finance/periods")]);
  if (!s.ok) return <ApiErrorState status={s.status} error={s.error} />;
  const canManage = me.permissions.includes("finance:manage");
  const canApprove = me.permissions.includes("finance:approve");
  return (
    <div className="flex flex-col gap-4">
      <Section title="Rekening dan pengingat" description="Ditampilkan di portal wali sebagai petunjuk pembayaran.">
        {canManage ? <SettingsForm setting={s.data} /> : (
          <DefinitionList items={[
            { label: "Bank", value: s.data.bankName ?? "—" },
            { label: "Nomor rekening", value: s.data.accountNumber ?? "—" },
            { label: "Atas nama", value: s.data.accountHolder ?? "—" },
            { label: "Pengingat", value: `${s.data.reminderDaysBefore} hari sebelum jatuh tempo` },
            { label: "Petunjuk", value: s.data.instructions ?? "—" },
          ]} />
        )}
      </Section>
      <Section title="Tutup periode" description="Bulan yang ditutup tidak bisa menerima pembayaran, refund, atau pembatalan bertanggal di bulan itu. Koreksi dicatat di periode yang masih terbuka.">
        {periods.ok && periods.data.length ? (
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {periods.data.map((p) => <li key={p.period} className="flex flex-wrap justify-between gap-2 p-3"><span className="font-medium">{periodLabel(p.period)}{p.note ? <span className="font-normal text-muted-foreground"> · {p.note}</span> : null}</span><span className="text-muted-foreground">{p.closedBy}, {p.closedAt.slice(0, 10)}</span></li>)}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Belum ada periode yang ditutup.</p>}
        {canApprove && <div className="mt-2"><PeriodCloseForm defaultPeriod={lastMonth()} /></div>}
      </Section>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Pengaturan keuangan" description="Rekening sekolah, pengingat tagihan, dan tutup periode bulanan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
