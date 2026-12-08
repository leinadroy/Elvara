import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SAFETY_CATEGORY_LABELS, type SafetyCaseListItem } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { CaseStatusPill, Pill, UrgencyPill } from "@/components/safety/safety-bits";
import { apiGet } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Kasus keselamatan" };

const ACCESS = { OWNER: "Penanggung jawab", MEMBER: "Anggota tim", GRANT: "Akses darurat" } as const;

async function Content() {
  const res = await apiGet<SafetyCaseListItem[]>("/safety/cases");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.length) return <EmptyState title="Tidak ada kasus untuk Anda" description="Kasus muncul di sini bila Anda penanggung jawab, anggota tim aktif, atau memegang akses darurat." />;
  return (
    <ul className="mx-auto flex w-full max-w-3xl flex-col gap-2">
      {res.data.map((c) => (
        <li key={c.id}>
          <Link href={`/safety/cases/${c.id}`} className="flex flex-col gap-1 rounded-xl border p-3 hover:bg-muted">
            <span className="flex flex-wrap items-center gap-2">
              <strong>{c.reportNo}</strong><CaseStatusPill s={c.status} /><UrgencyPill u={c.urgency} />
              {c.overdueTasks > 0 && <Pill tone="warn">{c.overdueTasks} tugas lewat tenggat</Pill>}
            </span>
            <span className="text-sm">{SAFETY_CATEGORY_LABELS[c.category]}{c.student ? ` · ${c.student}` : ""}</span>
            <span className="text-xs text-muted-foreground">{c.access === "OWNER" ? "Anda penanggung jawab" : `${ACCESS[c.access]} · penanggung jawab ${c.ownerName}`} · dibuka {formatDate(c.openedAt)} · {c.openTasks} tugas terbuka</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function CasesPage() {
  return (
    <>
      <PageHeader title="Kasus keselamatan" description="Hanya kasus yang Anda pegang atau ikuti. Isi kasus rahasia; setiap pembukaan tercatat." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
