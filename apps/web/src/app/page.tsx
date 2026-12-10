import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Bus,
  CalendarRange,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  HeartPulse,
  KeyRound,
  Megaphone,
  ScrollText,
  ShieldCheck,
  UserCheck,
  UsersRound,
  UtensilsCrossed,
  Wallet,
  BriefcaseBusiness,
} from "lucide-react";
import { Logo } from "@/components/shell/icons";

export const metadata: Metadata = {
  title: { absolute: "Elvara · Ekosistem digital sekolah" },
  description:
    "Absensi, nilai, rapor, tagihan, kantin, antar-jemput, tamu, dan keselamatan siswa dalam satu platform. Setiap warga sekolah melihat bagiannya sendiri.",
};

/** Tautan permintaan demo (mis. formulir atau mailto) diatur per penerapan; tanpa nilai, tombol demo disembunyikan. */
const CONTACT_URL = process.env.LANDING_CONTACT_URL?.trim() || null;

const PAINS = ["Absensi di kertas", "Nilai di spreadsheet", "Tagihan di buku kas", "Pengumuman di grup chat"];

const ROLES: { kicker: string; title: string; text: string; points: string[]; img: string; alt: string }[] = [
  {
    kicker: "Guru",
    title: "Absensi dan nilai dari satu layar.",
    text: "Jadwal hari ini langsung tampil. Guru mengisi absensi per pertemuan, memberi nilai, dan rapor disusun dari data yang sama tanpa salin-tempel.",
    points: ["Absensi per sesi dengan koreksi tercatat", "Penilaian dan capaian pembelajaran", "Rapor digital dengan alur peninjauan"],
    img: "/landing/absensi.webp",
    alt: "Layar Absensi hari ini milik guru di Elvara",
  },
  {
    kicker: "Orang tua",
    title: "Wali ikut memantau, dari mana saja.",
    text: "Orang tua melihat kehadiran, nilai, rapor, dan tagihan anak, mengirim konfirmasi transfer, mengisi saldo kantin, dan mendaftarkan antar-jemput.",
    points: ["Hanya anak yang hubungannya sudah diverifikasi", "Notifikasi alpa, tagihan, dan pengumuman", "Izin keluar dan pesanan kantin dari ponsel"],
    img: "/landing/wali.webp",
    alt: "Halaman Tagihan anak di portal orang tua Elvara",
  },
  {
    kicker: "Tata usaha",
    title: "Tagihan dan pembayaran tanpa buku kas.",
    text: "Terbitkan tagihan massal dari rencana biaya, catat pembayaran dengan kuitansi bernomor, verifikasi konfirmasi transfer, dan cocokkan mutasi bank dari file CSV.",
    points: ["Keringanan, refund, dan pembatalan lewat persetujuan", "Saldo kantin prabayar dan setoran kios", "Tagihan antar-jemput bulanan per rute"],
    img: "/landing/pembayaran.webp",
    alt: "Daftar Pembayaran tata usaha di Elvara",
  },
  {
    kicker: "Keamanan kampus",
    title: "Tamu dan kendaraan tercatat di pos.",
    text: "Petugas pos mencatat tamu yang masuk dan keluar, izin keluar siswa, dan kendaraan. Insiden dicatat dan diteruskan ke penanganan yang tepat.",
    points: ["Praregistrasi tamu oleh pegawai", "Izin keluar siswa dengan persetujuan wali kelas", "Laporan keamanan yang bisa diekspor"],
    img: "/landing/tamu.webp",
    alt: "Layar Tamu di pos untuk petugas keamanan di Elvara",
  },
];

const MODULES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: UsersRound, title: "Data induk", text: "Siswa, pegawai, wali, kelas, tahun ajaran, impor CSV." },
  { icon: ClipboardCheck, title: "Absensi", text: "Per sesi, rekap, dan notifikasi alpa ke wali." },
  { icon: GraduationCap, title: "Akademik & rapor", text: "Jadwal, tugas, penilaian, rapor digital." },
  { icon: Wallet, title: "Keuangan", text: "Tagihan, pembayaran, persetujuan, rekonsiliasi." },
  { icon: UtensilsCrossed, title: "Kantin", text: "Menu, pesanan per jam istirahat, saldo prabayar." },
  { icon: Bus, title: "Antar-jemput", text: "Rute, pendaftaran, manifest naik-turun." },
  { icon: UserCheck, title: "Tamu & izin keluar", text: "Pos jaga, kendaraan, insiden keamanan." },
  { icon: HeartPulse, title: "Keselamatan & kesehatan", text: "Laporan rahasia, SOS, kunjungan ruang kesehatan, konseling." },
  { icon: BriefcaseBusiness, title: "Pegawai", text: "Jadwal tugas, kehadiran pegawai, cuti dan izin." },
  { icon: BookOpen, title: "Perpustakaan & fasilitas", text: "Katalog, peminjaman, ruang, aset, perbaikan." },
  { icon: CalendarRange, title: "Ekstrakurikuler", text: "Pendaftaran, kegiatan, dan kehadiran ekstrakurikuler." },
  { icon: Megaphone, title: "Pengumuman", text: "Pesan ke peran atau kelas, dengan notifikasi." },
];

const TRUST: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: ShieldCheck, title: "Akses sesuai peran", text: "Guru, wali, siswa, tata usaha, kantin, dan petugas pos masing-masing hanya melihat data yang menjadi bagiannya." },
  { icon: ScrollText, title: "Jejak audit", text: "Perubahan data penting dan pembukaan dokumen sensitif tercatat: siapa, kapan, dan apa yang berubah." },
  { icon: KeyRound, title: "Verifikasi dua langkah", text: "Akun yang menangani data penting dapat dilindungi dengan aplikasi autentikator." },
  { icon: HeartPulse, title: "Laporan keselamatan rahasia", text: "Laporan siswa dibaca konselor; pegawai yang disebut terlibat tidak dapat membukanya." },
];

const STEPS = [
  { title: "Impor data", text: "Siswa, pegawai, wali, dan kelas dimasukkan dari file CSV, lalu diperiksa sebelum disimpan." },
  { title: "Undang warga sekolah", text: "Guru, staf, dan wali menerima tautan undangan untuk membuat akun sendiri." },
  { title: "Mulai bertahap", text: "Mulai dari absensi dan pengumuman, lalu nilai, keuangan, dan layanan lain saat sekolah siap." },
];

const FAQ = [
  { q: "Apakah guru dan orang tua perlu memasang aplikasi?", a: "Tidak. Elvara dibuka lewat browser, di laptop maupun ponsel." },
  { q: "Apakah pembayaran bisa online?", a: "Saat ini pembayaran memakai transfer bank atau tunai. Wali mengirim konfirmasi transfer, tata usaha memverifikasinya dan dapat mencocokkannya dengan mutasi bank. Pembayaran lewat payment gateway belum tersedia." },
  { q: "Bisakah sekolah memakai sebagian modul saja?", a: "Bisa. Setiap modul dapat mulai dipakai saat sekolah siap, karena semuanya memakai data induk yang sama." },
  { q: "Siapa yang bisa melihat data keuangan siswa?", a: "Tata usaha dan kepala sekolah, serta wali yang hak keuangannya sudah dibuka sekolah untuk anak tersebut." },
];

function Shot({ src, alt, eager = false }: { src: string; alt: string; eager?: boolean }) {
  return (
    <figure className="overflow-hidden rounded-2xl border bg-card shadow-[0_24px_60px_-28px_rgb(124_16_37/0.45)]">
      <div className="flex items-center gap-1.5 border-b bg-muted/60 px-3 py-2" aria-hidden="true">
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
      </div>
      <Image src={src} alt={alt} width={1192} height={800} className="h-auto w-full" sizes="(min-width: 1024px) 560px, 100vw" {...(eager ? { loading: "eager" as const, fetchPriority: "high" as const } : {})} />
    </figure>
  );
}

function PrimaryCta({ className = "" }: { className?: string }) {
  return CONTACT_URL ? (
    <a href={CONTACT_URL} className={`inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 font-medium text-primary-foreground hover:bg-primary/90 ${className}`}>
      Jadwalkan demo
    </a>
  ) : null;
}

function LoginCta({ solid = false }: { solid?: boolean }) {
  return (
    <Link
      href="/login"
      className={`inline-flex h-11 items-center justify-center rounded-lg px-5 font-medium ${solid ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border bg-background hover:bg-muted"}`}
    >
      Masuk ke Elvara
    </Link>
  );
}

export default function Home() {
  return (
    <div data-theme="elvara" className="flex flex-1 flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
        <nav aria-label="Navigasi utama" className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="Elvara, halaman utama" className="text-lg"><Logo /></Link>
          <ul className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
            <li><a href="#peran" className="hover:text-foreground">Untuk siapa</a></li>
            <li><a href="#modul" className="hover:text-foreground">Modul</a></li>
            <li><a href="#keamanan" className="hover:text-foreground">Keamanan data</a></li>
            <li><a href="#tanya" className="hover:text-foreground">Tanya jawab</a></li>
          </ul>
          <Link href="/login" className="inline-flex h-9 items-center rounded-lg border px-4 text-sm font-medium hover:bg-muted">Masuk</Link>
        </nav>
      </header>

      <main id="konten" className="flex flex-col">
        {/* Pembuka */}
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[520px] bg-[radial-gradient(60%_60%_at_80%_0%,var(--module-tint),transparent)]" aria-hidden="true" />
          <div className="relative mx-auto grid w-full max-w-6xl items-center gap-10 px-4 pt-14 pb-16 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:pt-20">
            <div className="flex flex-col gap-5">
              <p className="text-sm font-semibold tracking-wide text-primary uppercase">Ekosistem digital sekolah</p>
              <h1 className="text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
                Sekolah tertata.<span className="block text-primary">Warga sekolah tenang.</span>
              </h1>
              <p className="max-w-xl text-lg text-pretty text-muted-foreground">
                Absensi, nilai, rapor, tagihan, kantin, antar-jemput, tamu, dan keselamatan siswa dalam satu platform. Setiap orang melihat bagiannya sendiri.
              </p>
              <div className="flex flex-wrap gap-3">
                <PrimaryCta />
                <LoginCta solid={!CONTACT_URL} />
                <a href="#peran" className="inline-flex h-11 items-center justify-center rounded-lg px-3 font-medium text-primary hover:underline">Lihat fiturnya</a>
              </div>
              <p className="text-sm text-muted-foreground">Dibuka lewat browser di laptop atau ponsel. Tanpa aplikasi tambahan.</p>
            </div>
            <Shot src="/landing/beranda.webp" alt="Beranda kepala sekolah di Elvara dengan ringkasan siswa, pegawai, dan kehadiran" eager />
          </div>
        </section>

        {/* Masalah */}
        <section aria-labelledby="masalah" className="bg-primary text-primary-foreground">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-12 sm:px-6">
            <h2 id="masalah" className="text-2xl font-semibold text-balance sm:text-3xl">Waktu sekolah habis untuk mengurus alat, bukan mengurus siswa.</h2>
            <ul className="flex flex-wrap gap-2">
              {PAINS.map((p) => (
                <li key={p} className="rounded-full border border-primary-foreground/30 px-4 py-1.5 text-sm line-through decoration-[var(--brand-accent)] decoration-2">{p}</li>
              ))}
            </ul>
            <p className="max-w-2xl text-primary-foreground/85">Elvara menyatukan semuanya dalam satu data. Guru tidak mengetik ulang, tata usaha tidak menyalin buku kas, dan orang tua tidak bertanya lewat grup chat.</p>
          </div>
        </section>

        {/* Per peran */}
        <section id="peran" aria-labelledby="peran-judul" className="mx-auto flex w-full max-w-6xl scroll-mt-20 flex-col gap-16 px-4 py-20 sm:px-6">
          <div className="flex max-w-2xl flex-col gap-3">
            <p className="text-sm font-semibold tracking-wide text-primary uppercase">Untuk siapa</p>
            <h2 id="peran-judul" className="text-3xl font-semibold tracking-tight text-balance">Beranda yang berbeda untuk setiap peran.</h2>
            <p className="text-muted-foreground">Kepala sekolah, guru, wali kelas, tata usaha, orang tua, siswa, kantin, petugas pos, konselor, dan petugas ruang kesehatan masing-masing membuka beranda berisi pekerjaan hari ini.</p>
          </div>
          {ROLES.map((r, i) => (
            <article key={r.kicker} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
              <div className={`flex flex-col gap-4 ${i % 2 ? "lg:order-2" : ""}`}>
                <p className="text-sm font-semibold tracking-wide text-[var(--brand-accent)] uppercase">{r.kicker}</p>
                <h3 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{r.title}</h3>
                <p className="text-muted-foreground">{r.text}</p>
                <ul className="flex flex-col gap-2 text-sm">
                  {r.points.map((p) => (
                    <li key={p} className="flex gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />{p}</li>
                  ))}
                </ul>
              </div>
              <Shot src={r.img} alt={r.alt} />
            </article>
          ))}
        </section>

        {/* Modul */}
        <section id="modul" aria-labelledby="modul-judul" className="scroll-mt-20 border-y bg-muted/40">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-20 sm:px-6">
            <div className="flex max-w-2xl flex-col gap-3">
              <p className="text-sm font-semibold tracking-wide text-primary uppercase">Modul</p>
              <h2 id="modul-judul" className="text-3xl font-semibold tracking-tight text-balance">Satu platform, seluruh urusan sekolah.</h2>
              <p className="text-muted-foreground">Semua modul memakai data siswa, pegawai, dan wali yang sama, jadi tidak ada data yang diketik dua kali.</p>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {MODULES.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex flex-col gap-2 rounded-2xl border bg-card p-5">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl bg-[var(--module-tint)] text-primary"><Icon className="size-5" aria-hidden="true" /></span>
                  <p className="font-semibold">{title}</p>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Keamanan data */}
        <section id="keamanan" aria-labelledby="keamanan-judul" className="mx-auto flex w-full max-w-6xl scroll-mt-20 flex-col gap-8 px-4 py-20 sm:px-6">
          <div className="flex max-w-2xl flex-col gap-3">
            <p className="text-sm font-semibold tracking-wide text-primary uppercase">Keamanan data</p>
            <h2 id="keamanan-judul" className="text-3xl font-semibold tracking-tight text-balance">Data siswa dijaga, bukan sekadar disimpan.</h2>
          </div>
          <ul className="grid gap-6 sm:grid-cols-2">
            {TRUST.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Icon className="size-5" aria-hidden="true" /></span>
                <span className="flex flex-col gap-1"><span className="font-semibold">{title}</span><span className="text-sm text-muted-foreground">{text}</span></span>
              </li>
            ))}
          </ul>
        </section>

        {/* Langkah mulai */}
        <section aria-labelledby="mulai" className="border-y bg-muted/40">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-20 sm:px-6">
            <div className="flex max-w-2xl flex-col gap-3">
              <p className="text-sm font-semibold tracking-wide text-primary uppercase">Cara mulai</p>
              <h2 id="mulai" className="text-3xl font-semibold tracking-tight text-balance">Mulai dari data yang sudah sekolah miliki.</h2>
            </div>
            <ol className="grid gap-4 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex flex-col gap-2 rounded-2xl border bg-card p-6">
                  <span className="text-3xl font-semibold text-primary tabular-nums">{i + 1}</span>
                  <p className="font-semibold">{s.title}</p>
                  <p className="text-sm text-muted-foreground">{s.text}</p>
                </li>
              ))}
            </ol>
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden="true" />Template CSV dan pemeriksaan baris tersedia di menu Impor data.</p>
          </div>
        </section>

        {/* Tanya jawab */}
        <section id="tanya" aria-labelledby="tanya-judul" className="mx-auto flex w-full max-w-3xl scroll-mt-20 flex-col gap-6 px-4 py-20 sm:px-6">
          <h2 id="tanya-judul" className="text-3xl font-semibold tracking-tight">Tanya jawab</h2>
          <div className="flex flex-col divide-y rounded-2xl border bg-card">
            {FAQ.map((f) => (
              <details key={f.q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.q}
                  <span aria-hidden="true" className="text-xl text-primary transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Penutup */}
        <section aria-labelledby="penutup" className="px-4 pb-20 sm:px-6">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-5 rounded-3xl bg-primary px-6 py-12 text-primary-foreground sm:px-12">
            <h2 id="penutup" className="max-w-2xl text-3xl font-semibold tracking-tight text-balance">Saatnya sekolah Anda bekerja dari satu data.</h2>
            <p className="max-w-xl text-primary-foreground/85">Sekolah tertata, guru fokus mengajar, dan orang tua tahu kabar anaknya tanpa harus bertanya.</p>
            <div className="flex flex-wrap gap-3">
              {CONTACT_URL && (
                <a href={CONTACT_URL} className="inline-flex h-11 items-center justify-center rounded-lg bg-background px-5 font-medium text-primary hover:bg-background/90">Jadwalkan demo</a>
              )}
              <Link href="/login" className={`inline-flex h-11 items-center justify-center rounded-lg px-5 font-medium ${CONTACT_URL ? "border border-primary-foreground/40 hover:bg-primary-foreground/10" : "bg-background text-primary hover:bg-background/90"}`}>
                Masuk ke Elvara
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-3 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:px-6">
          <Logo className="text-foreground" />
          <p>Ekosistem digital sekolah. Sekolah tertata, warga sekolah tenang.</p>
        </div>
      </footer>
    </div>
  );
}
