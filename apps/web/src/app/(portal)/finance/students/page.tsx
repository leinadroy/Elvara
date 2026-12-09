import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { FinanceStudentHit } from "@smart-school/contracts";
import { rupiah } from "@/components/finance/finance-views";
import { ListToolbar } from "@/components/list-toolbar";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Rekening siswa" };

async function Content({ searchParams }: PageProps<"/finance/students">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const q = sp.q?.trim() ?? "";
  const res = q.length >= 2 ? await apiGet<FinanceStudentHit[]>(`/finance/students${toQuery(raw, ["q"])}`) : null;
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar basePath="/finance/students" searchParams={sp} searchLabel="Nama atau NIS siswa (minimal 2 huruf)" />
      {!res ? (
        <EmptyState title="Cari siswa" description="Ketik nama atau NIS untuk membuka tagihan, pembayaran, dan saldo siswa." />
      ) : !res.ok ? (
        <ApiErrorState status={res.status} error={res.error} />
      ) : !res.data.length ? (
        <EmptyState title="Siswa tidak ditemukan" />
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {res.data.map((s) => (
            <li key={s.id}>
              <Link href={`/finance/students/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-muted">
                <span><span className="font-medium">{s.fullName}</span> <span className="text-xs text-muted-foreground">{s.nis} · {s.classCode ?? "—"}</span></span>
                <span className="text-sm tabular-nums">Sisa tagihan {rupiah(s.outstanding)}{s.credit ? ` · saldo ${rupiah(s.credit)}` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/finance/students">) {
  return (
    <>
      <PageHeader title="Rekening siswa" description="Cari siswa untuk mencatat pembayaran, membuat tagihan satuan, atau mengajukan keringanan." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
