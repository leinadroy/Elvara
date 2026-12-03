import type { Metadata } from "next";
import { Suspense } from "react";
import type { ExitPermitView, MyDuty } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { activePosts } from "@/components/security/guard-data";
import { DutyNotice, PermitCard } from "@/components/security/security-bits";
import { ReleaseAction } from "@/components/security/security-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Pelepasan siswa" };

async function Content() {
  const [duty, list, options] = await Promise.all([
    apiGet<MyDuty>("/security/me"),
    apiGet<ExitPermitView[]>("/security/exit-permits"),
    apiGet<{ id: string; name: string }[]>("/security/post-options"),
  ]);
  if (!duty.ok) return <ApiErrorState status={duty.status} error={duty.error} />;
  if (!list.ok) return <ApiErrorState status={list.status} error={list.error} />;
  const posts = activePosts(duty.data, options.ok ? options.data : []);
  const open = list.data.filter((p) => p.status === "APPROVED");
  const review = list.data.filter((p) => p.status === "NEEDS_REVIEW");
  const released = list.data.filter((p) => p.status === "RELEASED");
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <DutyNotice duty={duty.data} />
      <section className="flex flex-col gap-2" aria-labelledby="menunggu">
        <h2 id="menunggu" className="font-semibold">Menunggu dilepas ({open.length})</h2>
        {open.length ? (
          <ul className="flex flex-col gap-2">{open.map((p) => <PermitCard key={p.id} p={p} actions={<ReleaseAction permit={p} posts={posts} />} />)}</ul>
        ) : <EmptyState title="Tidak ada izin keluar yang menunggu" description="Hanya izin yang sudah disetujui untuk hari ini yang tampil." />}
      </section>
      {review.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="tinjauan">
          <h2 id="tinjauan" className="font-semibold">Perlu tinjauan ({review.length})</h2>
          <p className="text-sm text-muted-foreground">Penjemput tidak sesuai. Siswa tidak dilepas sampai wali kelas atau admin menyetujui ulang.</p>
          <ul className="flex flex-col gap-2">{review.map((p) => <PermitCard key={p.id} p={p} />)}</ul>
        </section>
      )}
      {released.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="dilepas">
          <h2 id="dilepas" className="font-semibold">Sudah dilepas hari ini</h2>
          <ul className="flex flex-col gap-2">{released.map((p) => <PermitCard key={p.id} p={p} />)}</ul>
        </section>
      )}
    </div>
  );
}

export default function SecurityExitPermitsPage() {
  return (
    <>
      <PageHeader title="Pelepasan siswa" description="Lepas siswa hanya dengan izin yang disetujui dan penjemput yang sesuai. Periksa identitas penjemput." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
