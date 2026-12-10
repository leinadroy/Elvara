import type { Metadata } from "next";
import { Suspense } from "react";
import { SAFETY_CATEGORY_LABELS, type SafetyAggregate } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Count, Section } from "@/components/safety/safety-bits";
import { apiGet, toQuery } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Ringkasan keselamatan" };

function Stat({ label, v, note }: { label: string; v: React.ReactNode; note?: string }) {
  return (
    <div className="flex flex-col rounded-xl border bg-card p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-2xl font-bold">{v}</span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}

async function Content({ searchParams }: PageProps<"/safety/analytics">) {
  const raw = await searchParams;
  const res = await apiGet<SafetyAggregate>(`/safety/analytics${toQuery(raw, ["from", "to"])}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const a = res.data;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <form action="/safety/analytics" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1"><span className="font-medium">Dari</span><input type="date" name="from" defaultValue={a.from} className="h-11 rounded-lg border bg-background px-2" /></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Sampai</span><input type="date" name="to" defaultValue={a.to} className="h-11 rounded-lg border bg-background px-2" /></label>
        <button type="submit" className="h-11 rounded-lg bg-primary px-4 text-primary-foreground">Terapkan</button>
      </form>
      <p className="text-xs text-muted-foreground">{formatDate(a.from)} sampai {formatDate(a.to)} · dihitung {formatDateTime(a.generatedAt)} · angka 1–4 ditampilkan &quot;&lt; 5&quot; agar tidak menunjuk orang tertentu · SOS latihan tidak dihitung.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Laporan" v={<Count v={a.reports.total} />} />
        <Stat label="Kasus terbuka" v={<Count v={a.cases.open} />} note={`Selesai: ${a.cases.closed}`} />
        <Stat label="Median waktu pemilahan" v={a.cases.medianTriageMinutes === null ? "—" : `${a.cases.medianTriageMinutes} mnt`} note={a.cases.triagedInTarget === null ? "Data belum cukup" : `${a.cases.triagedInTarget}% sesuai target`} />
        <Stat label="SOS" v={<Count v={a.sos.total} />} note={`Median diakui: ${a.sos.medianAckSeconds === null ? "—" : `${a.sos.medianAckSeconds} dtk`} · dieskalasi ${a.sos.unacknowledgedEscalations}`} />
        <Stat label="Kunjungan ruang kesehatan" v={<Count v={a.health.visits} />} note={`Dipulangkan ${a.health.sentHome} · dirujuk ${a.health.referred}`} />
        <Stat label="Permintaan konseling" v={<Count v={a.counseling.requests} />} note={`Selesai ${a.counseling.done}`} />
        <Stat label="Di luar lingkup" v={<Count v={a.reports.outOfScope} />} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Section title="Laporan per jenis">
          <table className="w-full text-sm"><tbody>{a.reports.byCategory.map((c) => <tr key={c.category} className="border-b last:border-0"><td className="py-1">{SAFETY_CATEGORY_LABELS[c.category]}</td><td className="py-1 text-right font-semibold"><Count v={c.count} /></td></tr>)}</tbody></table>
        </Section>
        <Section title="Laporan per bulan">
          {a.reports.byMonth.length ? <table className="w-full text-sm"><tbody>{a.reports.byMonth.map((m) => <tr key={m.month} className="border-b last:border-0"><td className="py-1">{m.month}</td><td className="py-1 text-right font-semibold"><Count v={m.count} /></td></tr>)}</tbody></table> : <p className="text-sm text-muted-foreground">Belum ada laporan pada rentang ini.</p>}
        </Section>
      </div>
    </div>
  );
}

export default function AnalyticsPage(props: PageProps<"/safety/analytics">) {
  return (
    <>
      <PageHeader title="Ringkasan keselamatan" description="Angka agregat tanpa isi laporan, untuk kepala sekolah dan konselor." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
