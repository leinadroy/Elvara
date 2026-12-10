import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ACCESS_SUBJECT_KIND_LABELS, type CardHolderRow, type ClassGroupListItem, type Paginated } from "@smart-school/contracts";
import { Pager } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { CardStatusBadge } from "@/components/security/access-bits";
import { IssueCardsForm, IssueOneAction, RevokeCardAction } from "@/components/security/access-forms";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Kartu akses" };

const KEYS = ["kind", "classGroupId", "status", "q", "page"] as const;
const sel = "h-11 rounded-lg border bg-background px-2 text-base";

async function Content({ searchParams }: PageProps<"/security/access-cards">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const kind = sp.kind === "EMPLOYEE" ? "EMPLOYEE" : "STUDENT";
  const [res, classes] = await Promise.all([
    apiGet<Paginated<CardHolderRow>>(`/security/access-cards${toQuery(raw, KEYS)}`),
    apiGet<ClassGroupListItem[]>("/class-groups"),
  ]);
  const classOpts = classes.ok ? classes.data.filter((c) => c.status === "ACTIVE").map((c) => ({ value: c.id, label: c.code })) : [];
  const printHref = kind === "EMPLOYEE" ? "/security/access-cards/print?kind=EMPLOYEE" : sp.classGroupId ? `/security/access-cards/print?classGroupId=${sp.classGroupId}` : null;
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Terbitkan kartu</h2>
        <div className="rounded-2xl border bg-card p-4"><IssueCardsForm classes={classOpts} /></div>
      </section>
      <section className="flex flex-col gap-3">
        <form role="search" action="/security/access-cards" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          <label className="flex flex-col gap-1"><span className="font-medium">Jenis</span>
            <select name="kind" defaultValue={kind} className={sel}><option value="STUDENT">Siswa</option><option value="EMPLOYEE">Pegawai</option></select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Rombel (siswa)</span>
            <select name="classGroupId" defaultValue={sp.classGroupId ?? ""} className={sel}><option value="">Semua</option>{classOpts.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Kartu</span>
            <select name="status" defaultValue={sp.status ?? ""} className={sel}><option value="">Semua</option><option value="ACTIVE">Aktif</option><option value="NONE">Belum ada kartu aktif</option><option value="LOST">Dilaporkan hilang</option><option value="REVOKED">Dicabut</option></select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Nama</span><input type="search" name="q" defaultValue={sp.q ?? ""} className={sel} /></label>
          <div className="flex items-end gap-2">
            <button type="submit" className="h-11 rounded-lg bg-primary px-4 text-primary-foreground">Terapkan</button>
            {printHref && <Link href={printHref} className="text-sm text-primary underline">Cetak kartu</Link>}
          </div>
        </form>
        {!res.ok ? (
          <ApiErrorState status={res.status} error={res.error} />
        ) : !res.data.items.length ? (
          <EmptyState title="Tidak ada data" description="Ubah filter, atau terbitkan kartu untuk rombel atau pegawai." />
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-3 py-2 font-medium">Nama</th><th className="px-3 py-2 font-medium">{kind === "STUDENT" ? "Rombel" : "Jabatan"}</th><th className="px-3 py-2 font-medium">Kartu</th><th className="px-3 py-2 font-medium">Terbit</th><th className="px-3 py-2" /></tr></thead>
                <tbody className="divide-y">
                  {res.data.items.map((r) => {
                    const active = r.card?.status === "ACTIVE";
                    return (
                      <tr key={r.personId}>
                        <td className="px-3 py-2 font-medium">{r.name}<span className="sr-only"> ({ACCESS_SUBJECT_KIND_LABELS[r.kind]})</span></td>
                        <td className="px-3 py-2">{r.unit ?? "—"}</td>
                        <td className="px-3 py-2">
                          <CardStatusBadge status={r.card?.status ?? null} />
                          {r.card && <span className="ml-2 font-mono text-xs text-muted-foreground">…{r.card.code}</span>}
                          {r.card && !active && r.card.revokeReason && <span className="block text-xs text-muted-foreground">{r.card.revokeReason}</span>}
                        </td>
                        <td className="px-3 py-2">{r.card ? formatDate(r.card.issuedAt) : "—"}</td>
                        <td className="px-3 py-2 text-right">
                          <span className="inline-flex flex-wrap justify-end gap-2">
                            {active && <Link className="inline-flex h-8 items-center text-sm text-primary underline" href={`/security/access-cards/print?personId=${r.personId}`}>Cetak</Link>}
                            {active && r.card && <RevokeCardAction id={r.card.id} name={r.name} />}
                            <IssueOneAction personId={r.personId} reissue={active} />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager basePath="/security/access-cards" sp={sp} page={res.data.page} pageSize={res.data.pageSize} total={res.data.total} />
          </>
        )}
      </section>
    </div>
  );
}

export default function AccessCardsPage(props: PageProps<"/security/access-cards">) {
  return (
    <>
      <PageHeader title="Kartu akses" description="Kartu QR untuk siswa dan pegawai aktif: terbitkan per rombel atau semua pegawai, cabut, dan cetak. Kartu pemilik yang tidak aktif dicabut otomatis." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
