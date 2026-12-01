import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { GUARDIAN_RELATIONSHIP_LABELS, type GuardianDetail } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, getMe } from "@/lib/api-server";
import { GuardianEditForm } from "./guardian-edit-form";

export const metadata: Metadata = { title: "Data wali" };

const STATUS: Record<string, string> = { PENDING: "Menunggu verifikasi", VERIFIED: "Terverifikasi", REVOKED: "Dicabut" };

async function Content({ params }: PageProps<"/admin/guardians/[guardianId]">) {
  const { guardianId } = await params;
  const [res, me] = await Promise.all([apiGet<GuardianDetail>(`/guardians/${guardianId}`), getMe()]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const g = res.data;
  return (
    <div className="flex flex-col gap-6">
      <GuardianEditForm guardian={g} readOnly={!me.permissions.includes("people:manage")} />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Anak tertaut</h2>
        {!g.children.length ? <p className="text-sm text-muted-foreground">Belum ada. Tautkan wali dari halaman siswa.</p> : (
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {g.children.map((c) => (
              <li key={c.studentId} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Link href={`/admin/students/${c.studentId}`} className="text-primary underline">{c.fullName} <span className="text-xs text-muted-foreground">NIS {c.nis}</span></Link>
                <span className="text-xs text-muted-foreground">{GUARDIAN_RELATIONSHIP_LABELS[c.relationship as keyof typeof GUARDIAN_RELATIONSHIP_LABELS] ?? c.relationship} · {STATUS[c.status] ?? c.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function GuardianPage(props: PageProps<"/admin/guardians/[guardianId]">) {
  return (
    <>
      <PageHeader title="Data wali" back={{ href: "/admin/guardians", label: "Daftar wali" }} description="Ubah data diri wali. Hubungan dengan siswa dan undangan diatur dari halaman siswa." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
