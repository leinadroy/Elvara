import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { SafetyHelp } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { HelpContacts, Section } from "@/components/safety/safety-bits";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Bantuan" };

const big = "inline-flex min-h-14 items-center justify-center rounded-xl px-6 text-lg font-semibold";

async function Content() {
  const res = await apiGet<SafetyHelp>("/safety/help");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const h = res.data;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        {h.canSendSos && <Link href="/safety/emergencies/new" className={`${big} bg-destructive text-white hover:bg-destructive/90`}>SOS: butuh bantuan sekarang</Link>}
        {h.canReport && <Link href="/safety/reports/new" className={`${big} bg-primary text-primary-foreground hover:bg-primary/90`}>Laporkan sesuatu</Link>}
      </div>
      {!h.sosEnabled && <p className="text-sm text-muted-foreground">SOS belum diaktifkan sekolah. Dalam keadaan darurat, cari guru atau petugas terdekat{h.helpContacts ? " atau hubungi nomor di bawah" : ""}.</p>}
      <HelpContacts contacts={h.helpContacts} />
      <Section title="Siapa yang membaca laporan Anda?">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
          <li>Laporan dibaca konselor BK{h.counselors.length ? `: ${h.counselors.join(", ")}` : ""}. Pegawai yang Anda sebut terlibat tidak menerima dan tidak dapat membaca laporan itu.</li>
          <li>Anda memilih apakah nama Anda boleh diketahui tim yang menangani, atau hanya konselor penerima dan penanggung jawab.</li>
          <li>Admin sekolah dan kepala sekolah tidak membaca isi laporan. Kepala sekolah hanya dapat membukanya lewat akses darurat yang tercatat.</li>
          <li>Bila ada bahaya serius bagi seseorang, petugas dapat perlu melibatkan pihak lain sesuai aturan sekolah. Anda akan diberi tahu lewat pesan di laporan.</li>
          <li>Anda dapat mengikuti status dan membalas pesan konselor di <Link href="/safety/reports" className="text-primary underline">Laporan saya</Link>.</li>
        </ul>
      </Section>
      {h.canSendDrill && (
        <p className="text-sm text-muted-foreground">Latihan: <Link href="/safety/emergencies/new?latihan=1" className="text-primary underline">kirim SOS latihan</Link> untuk menguji alur tanpa masuk statistik.</p>
      )}
    </div>
  );
}

export default function HelpPage() {
  return (
    <>
      <PageHeader title="Bantuan" description="Minta bantuan atau laporkan perundungan, kekerasan, ancaman, atau hal lain yang membuat Anda atau teman tidak aman." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
