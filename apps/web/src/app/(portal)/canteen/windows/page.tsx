import type { Metadata } from "next";
import { Suspense } from "react";
import type { PickupWindowView } from "@smart-school/contracts";
import { EditWindow, WindowForm } from "@/components/canteen/canteen-forms";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Jam ambil kantin" };

async function Content() {
  const res = await apiGet<PickupWindowView[]>("/canteen/windows");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Tambah jam ambil" description="Batas pesan harus sebelum jam ambil dimulai.">
        <WindowForm />
      </Section>
      {!res.data.length ? <EmptyState title="Belum ada jam ambil" /> : (
        <ul className="flex flex-col gap-2">
          {res.data.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card p-4">
              <span className="flex flex-col"><span className="font-semibold">{w.name}</span><span className="text-sm text-muted-foreground">Pesan sebelum {w.orderCutoff} · ambil {w.pickupStart}–{w.pickupEnd}</span></span>
              <span className="flex flex-wrap items-center gap-2"><StatusPill tone={w.isActive ? "ok" : "muted"}>{w.isActive ? "Aktif" : "Nonaktif"}</StatusPill><EditWindow window={w} /></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Jam ambil kantin" description="Jendela istirahat untuk pesan-ambil, berlaku pada hari sekolah." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
