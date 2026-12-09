import type { ReactNode } from "react";
import { TICKET_STATUS_LABELS, type TicketView } from "@smart-school/contracts";
import Link from "next/link";

/** Label status sebagai teks + warna (blueprint: warna tidak berdiri sendiri). */
export type Tone = "ok" | "warn" | "bad" | "muted" | "module";

export function StatusPill({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  const cls =
    tone === "ok" ? "bg-secondary text-secondary-foreground"
      : tone === "warn" ? "border border-primary text-foreground"
      : tone === "bad" ? "bg-primary text-primary-foreground"
      : tone === "module" ? "border border-[var(--module)] text-foreground"
      : "bg-muted text-muted-foreground";
  return <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>{children}</span>;
}

/** Tab navigasi berbasis URL (filter tersimpan di query string). */
export function UrlTabs({ items, current, label = "Saring" }: { items: { key: string; label: string; href: string }[]; current: string; label?: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-4 text-sm">
      {items.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined} className={t.key === current ? "font-semibold underline" : "text-primary underline"}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function Section({ id, title, description, children, actions }: { id?: string; title: string; description?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export const rupiah = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);

export function TicketStatusPill({ t }: { t: Pick<TicketView, "status" | "priority"> }) {
  const tone = t.status === "CLOSED" || t.status === "CANCELLED" ? "muted" : t.status === "RESOLVED" ? "ok" : t.priority === "URGENT" || t.priority === "HIGH" ? "bad" : "module";
  return <StatusPill tone={tone}>{TICKET_STATUS_LABELS[t.status]}</StatusPill>;
}

/** Status garansi: tanggal habis dan peringatan bila tinggal ≤ 30 hari atau sudah habis. */
export function WarrantyPill({ daysLeft, until }: { daysLeft: number | null; until: string | null }) {
  if (daysLeft === null || !until) return <span className="text-muted-foreground">—</span>;
  const date = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${until}T00:00:00Z`));
  if (daysLeft < 0) return <StatusPill tone="muted">Habis {date}</StatusPill>;
  if (daysLeft <= 30) return <StatusPill tone="bad">{daysLeft === 0 ? "Habis hari ini" : `Habis dalam ${daysLeft} hari`}</StatusPill>;
  return <span className="text-xs">s.d. {date}</span>;
}

