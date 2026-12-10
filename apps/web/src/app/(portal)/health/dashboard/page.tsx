import type { Metadata } from "next";
import { areaDashboard } from "@/components/home/area-dashboard";

export const metadata: Metadata = { title: "Beranda ruang kesehatan" };

/** Beranda UKS (FR-41.6): siswa di UKS sekarang dan kunjungan hari ini. */
export default areaDashboard("health");
