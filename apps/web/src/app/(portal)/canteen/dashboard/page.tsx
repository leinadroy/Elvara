import type { Metadata } from "next";
import { areaDashboard } from "@/components/home/area-dashboard";

export const metadata: Metadata = { title: "Beranda kantin" };

/** Beranda akun Kantin (FR-41.12): pesanan menunggu, siap, diambil, dan menu habis. */
export default areaDashboard("canteen");
