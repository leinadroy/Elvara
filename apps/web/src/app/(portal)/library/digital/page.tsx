import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DIGITAL_AUDIENCE_LABELS, type CatalogPage, type DigitalResourceView } from "@smart-school/contracts";
import { EditToggle } from "@/components/edit-toggle";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { DigitalEditForm, DigitalUploadForm } from "@/components/services/library-extra";
import { apiGet, getMe } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Materi digital" };

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function Content() {
  const [res, me] = await Promise.all([apiGet<DigitalResourceView[]>("/library/digital"), getMe()]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const manager = me.permissions.includes("library:manage");
  const catalog = manager ? await apiGet<CatalogPage>("/library/items?page=1") : null;
  const items = catalog?.ok ? catalog.data.items.map((i) => ({ value: i.id, label: i.title })) : [];
  return (
    <div className="flex flex-col gap-4">
      {manager && (
        <Section title="Unggah materi" description="File disimpan privat dan hanya dapat diunduh pengguna yang sesuai audiensnya. Setiap unduhan tercatat.">
          <DigitalUploadForm items={items} />
        </Section>
      )}
      {!res.data.length ? <EmptyState title="Belum ada materi digital" /> : (
        <ul className="flex flex-col gap-3">
          {res.data.map((r) => (
            <li key={r.id} className={`flex flex-col gap-2 rounded-2xl border bg-card p-4 text-sm ${r.isActive ? "" : "opacity-70"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2 font-medium">{r.title} {!r.isActive && <StatusPill>Nonaktif</StatusPill>}</span>
                  <span className="text-xs text-muted-foreground">
                    {DIGITAL_AUDIENCE_LABELS[r.audience]} · {r.fileName} · {size(r.sizeBytes)} · {formatDate(r.createdAt)}
                  </span>
                  {r.catalogItem && <Link href={`/library/items/${r.catalogItem.id}`} className="text-xs text-primary underline">Judul: {r.catalogItem.title}</Link>}
                  {r.description && <span>{r.description}</span>}
                  {r.rightsNote && <span className="text-xs text-muted-foreground">Hak: {r.rightsNote}</span>}
                </div>
                <a href={`/api/v1/library/digital/${r.id}/content`} className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Unduh</a>
              </div>
              {manager && <EditToggle><DigitalEditForm resource={r} items={items} /></EditToggle>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function DigitalPage() {
  return (
    <>
      <PageHeader title="Materi digital" description="E-book, modul, dan bahan bacaan sekolah yang dapat diunduh sesuai peran." back={{ href: "/library", label: "Katalog" }} />
      <Suspense fallback={<LoadingBlock rows={5} />}><Content /></Suspense>
    </>
  );
}
