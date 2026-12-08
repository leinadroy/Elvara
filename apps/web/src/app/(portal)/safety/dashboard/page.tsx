import type { Metadata } from "next";
import { areaDashboard } from "@/components/home/area-dashboard";

export const metadata: Metadata = { title: "Beranda konselor" };

/** Beranda Konselor (FR-41.5): laporan perlu triase, kasus saya, SOS aktif, janji dan permintaan konseling. */
export default areaDashboard("safety");
