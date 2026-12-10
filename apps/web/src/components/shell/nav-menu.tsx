"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MenuGroup, MenuItem } from "@/lib/menu";
import { MENU_ICONS } from "./icons";

/** Urutan kelompok. Record memaksa setiap MenuGroup terdaftar: kelompok baru yang lupa ditambahkan gagal typecheck, bukan hilang diam-diam dari sidebar. */
const GROUP_RANK: Record<MenuGroup, number> = {
  Utama: 0,
  "Kelas & absensi": 1,
  Akademik: 2,
  Keamanan: 3,
  "Kantin & antar-jemput": 4,
  "Keselamatan & kesehatan": 5,
  Keuangan: 6,
  Layanan: 7,
  "Data induk": 8,
  Sekolah: 9,
  Pesan: 10,
  Sistem: 11,
  "Akun saya": 12,
};
const ORDER = (Object.keys(GROUP_RANK) as MenuGroup[]).sort((a, b) => GROUP_RANK[a] - GROUP_RANK[b]);

/** Menu utama per peran, dikelompokkan. Halaman aktif ditandai untuk pembaca layar (aria-current). */
export function NavMenu({ items }: { items: MenuItem[] }) {
  const pathname = usePathname();
  // Hanya satu menu aktif: tautan dengan awalan URL terpanjang (mis. /library/circulation, bukan /library).
  const matches = (href: string) => pathname === href || (!href.endsWith("/dashboard") && pathname.startsWith(`${href}/`));
  const activeHref = items.map((i) => i.href).filter(matches).sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => href === activeHref;
  return (
    <nav aria-label="Menu utama" className="flex flex-col gap-3">
      {ORDER.map((group) => {
        const groupItems = items.filter((i) => i.group === group);
        if (!groupItems.length) return null;
        return (
          <div key={group} className="flex flex-col gap-0.5">
            {group !== "Utama" && <p className="px-2 pb-0.5 text-[11px] font-medium text-muted-foreground">{group}</p>}
            <ul className="flex flex-col gap-0.5">
              {groupItems.map((item) => {
                const Icon = MENU_ICONS[item.icon];
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${active ? "bg-sidebar-primary font-medium text-sidebar-primary-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent"}`}
                    >
                      <Icon aria-hidden="true" className="size-4 shrink-0" />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
