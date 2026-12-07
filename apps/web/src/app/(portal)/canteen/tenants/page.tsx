import type { Metadata } from "next";
import { Suspense } from "react";
import type { TenantView } from "@smart-school/contracts";
import { EditTenant, MemberActions, MemberInvite, TenantForm } from "@/components/canteen/canteen-forms";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kios kantin" };

const ACCOUNT = { ACTIVE: "Akun aktif", INVITED: "Diundang", NONE: "Belum diundang" } as const;

async function Content() {
  const res = await apiGet<TenantView[]>("/canteen/tenants");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Tambah kios" description="Setiap kios punya kode untuk nomor pesanan dan masa kerja sama. Kios tidak dihapus; nonaktifkan bila berhenti.">
        <TenantForm />
      </Section>
      {!res.data.length ? <EmptyState title="Belum ada kios" /> : res.data.map((t) => (
        <section key={t.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4" aria-label={t.name}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold">{t.name} <span className="font-mono text-sm text-muted-foreground">({t.code})</span></h2>
              <p className="text-sm text-muted-foreground">{t.location ?? "Lokasi belum diisi"} · kerja sama {t.contractFrom} s.d. {t.contractUntil ?? "tanpa batas"}{t.contactName ? ` · ${t.contactName}` : ""}{t.contactPhone ? ` (${t.contactPhone})` : ""}</p>
              <p className="text-xs text-muted-foreground">{t.counts.approved} menu tampil · {t.counts.pending} menunggu persetujuan</p>
            </div>
            <StatusPill tone={t.activeToday ? "ok" : "muted"}>{t.activeToday ? "Aktif hari ini" : t.isActive ? "Di luar masa kerja sama" : "Nonaktif"}</StatusPill>
          </div>
          <EditTenant tenant={t} />
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Pengelola (akun Kantin)</h3>
            {t.members.length ? (
              <ul className="flex flex-col divide-y rounded-lg border">
                {t.members.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <span className="flex flex-col"><span className="font-medium">{m.fullName}</span><span className="text-xs text-muted-foreground">{m.email ?? "—"} · {m.isActive ? ACCOUNT[m.account] : "Akses dicabut"}</span></span>
                    <MemberActions member={m} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Belum ada pengelola.</p>}
            <MemberInvite tenantId={t.id} />
          </div>
        </section>
      ))}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Kios kantin" description="Kios, masa kerja sama, dan akun pengelola kios." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
