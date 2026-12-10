import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { WalletOverview } from "@smart-school/contracts";
import { Figure, Pager, rupiah } from "@/components/finance/finance-views";
import { ListToolbar } from "@/components/list-toolbar";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Saldo kantin" };

async function Content({ searchParams }: PageProps<"/finance/canteen">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const res = await apiGet<WalletOverview>(`/finance/wallets${toQuery(raw, ["q", "page"])}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Figure label="Total saldo kantin" value={rupiah(d.totalBalance)} note="Uang wali yang dititipkan; kewajiban sekolah, bukan pendapatan." />
        <Figure label="Siswa dengan saldo kantin" value={String(d.wallets)} />
      </div>
      <ListToolbar basePath="/finance/canteen" searchParams={sp} searchLabel="Nama atau NIS siswa" />
      {d.items.length ? (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">Saldo kantin per siswa</caption>
            <thead className="bg-muted text-left">
              <tr><th className="px-2 py-2 font-medium">Siswa</th><th className="px-2 py-2 text-right font-medium">Saldo</th><th className="px-2 py-2 text-right font-medium">Batas harian</th><th className="px-2 py-2 font-medium">Mutasi terakhir</th></tr>
            </thead>
            <tbody>
              {d.items.map((w) => (
                <tr key={w.student.id} className="border-t">
                  <td className="px-2 py-1.5"><Link className="underline" href={`/finance/students/${w.student.id}#saldo-kantin`}>{w.student.fullName}</Link><span className="block text-xs text-muted-foreground">{w.student.nis} · {w.student.classCode ?? "—"}</span></td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{rupiah(w.balance)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{w.dailyLimit ? rupiah(w.dailyLimit) : "—"}</td>
                  <td className="px-2 py-1.5 tabular-nums">{formatDateTime(w.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <EmptyState title="Belum ada saldo kantin" description="Saldo terbentuk saat tata usaha mencatat isi saldo atau memverifikasi transfer isi saldo dari wali." />}
      <Pager basePath="/finance/canteen" sp={sp} page={d.page} pageSize={d.pageSize} total={d.total} />
    </div>
  );
}

export default function Page(props: PageProps<"/finance/canteen">) {
  return (
    <>
      <PageHeader title="Saldo kantin" description="Saldo prabayar siswa untuk memesan di kantin. Isi saldo dicatat di Rekening siswa atau lewat konfirmasi transfer wali." actions={<LinkButton href="/finance/canteen/settlements" variant="outline">Setoran kios</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
