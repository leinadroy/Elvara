import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { CatalogPage } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { CatalogItemForm } from "@/components/services/library-forms";
import { apiGet, flatParams, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Katalog perpustakaan" };

async function Content({ searchParams }: PageProps<"/library">) {
  const sp = flatParams(await searchParams);
  const page = Math.max(1, Number(sp.page) || 1);
  const query = new URLSearchParams({ page: String(page), ...(sp.q ? { q: sp.q } : {}) });
  const [res, me] = await Promise.all([apiGet<CatalogPage>(`/library/items?${query}`), getMe()]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const manager = me.permissions.includes("library:manage");
  const { items, total, pageSize } = res.data;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (p: number) => `/library?${new URLSearchParams({ page: String(p), ...(sp.q ? { q: sp.q } : {}) })}`;
  return (
    <div className="flex flex-col gap-4">
      <form role="search" className="flex flex-wrap items-end gap-2" action="/library">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Cari judul, penulis, ISBN, atau kategori</span>
          <input name="q" defaultValue={sp.q ?? ""} className="h-9 w-72 max-w-full rounded-md border bg-background px-3 text-sm" />
        </label>
        <button type="submit" className="h-9 rounded-md bg-primary px-3 text-sm text-primary-foreground">Cari</button>
      </form>
      {!items.length ? (
        <EmptyState title={sp.q ? "Tidak ada judul yang cocok" : "Katalog masih kosong"} description={manager ? "Tambahkan judul lewat form di bawah." : undefined} />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium">Judul</th>
                <th className="px-3 py-2 font-medium">Penulis</th>
                <th className="px-3 py-2 font-medium">Kategori</th>
                <th className="px-3 py-2 font-medium">Tersedia</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2">
                    <Link href={`/library/items/${i.id}`} className="font-medium text-primary underline">{i.title}</Link>
                    {i.status === "WITHDRAWN" && <span className="ml-2"><StatusPill>Ditarik</StatusPill></span>}
                    {i.isbn && <span className="block text-xs text-muted-foreground">ISBN {i.isbn}</span>}
                  </td>
                  <td className="px-3 py-2">{i.author ?? "—"}</td>
                  <td className="px-3 py-2">{i.category ?? "—"}</td>
                  <td className="px-3 py-2 tabular-nums">
                    <StatusPill tone={i.available ? "ok" : "muted"}>{i.available} dari {i.copies}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Halaman" className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={link(page - 1)} className="text-primary underline">Sebelumnya</Link>}
          <span className="text-muted-foreground">Halaman {page} dari {pages} · {total} judul</span>
          {page < pages && <Link href={link(page + 1)} className="text-primary underline">Berikutnya</Link>}
        </nav>
      )}
      {manager && (
        <Section title="Tambah judul" description="Setelah judul tersimpan, buka judulnya untuk menambah eksemplar (barcode).">
          <CatalogItemForm />
        </Section>
      )}
    </div>
  );
}

export default function CatalogPage(props: PageProps<"/library">) {
  return (
    <>
      <PageHeader
        title="Katalog perpustakaan"
        description="Cari buku dan lihat ketersediaan eksemplar."
        actions={<LinkButton href="/library/my" variant="outline">Pinjaman saya</LinkButton>}
      />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
