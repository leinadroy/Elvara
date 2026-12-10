/** Modul tampilan per halaman, mengikuti penomoran dan warna infografis di docs/infographics. */
export type ModuleKey = "admin" | "akademik" | "siswa" | "pegawai" | "perpustakaan" | "fasilitas" | "aset" | "ekskul" | "wali" | "keamanan" | "kantin" | "transportasi" | "keselamatan" | "uks" | "keuangan" | "command";

export const MODULES: Record<ModuleKey, { label: string; infographic: string }> = {
  admin: { label: "Administrasi sekolah", infographic: "01" },
  akademik: { label: "Manajemen akademik", infographic: "02" },
  siswa: { label: "Portal saya", infographic: "03" },
  pegawai: { label: "Guru & staf", infographic: "04" },
  keamanan: { label: "Keamanan kampus", infographic: "07" },
  wali: { label: "Portal wali", infographic: "09" },
  perpustakaan: { label: "Perpustakaan", infographic: "11" },
  fasilitas: { label: "Fasilitas kampus", infographic: "12" },
  aset: { label: "Aset & pemeliharaan", infographic: "13" },
  ekskul: { label: "Ekstrakurikuler", infographic: "14" },
  kantin: { label: "Kantin & layanan", infographic: "15" },
  transportasi: { label: "Antar-jemput", infographic: "16" },
  keselamatan: { label: "Keselamatan siswa", infographic: "06" },
  uks: { label: "Ruang kesehatan & konseling", infographic: "17" },
  keuangan: { label: "Keuangan", infographic: "10" },
  command: { label: "Command center", infographic: "21" },
};

const ROUTES: [RegExp, ModuleKey][] = [
  [/^\/(security|visits|vehicles|exit-permits|guardian\/exit-permits|student\/exit-permits)/, "keamanan"],
  [/^\/(canteen|student\/canteen|guardian\/canteen)/, "kantin"],
  [/^\/(finance|guardian\/finance)/, "keuangan"],
  [/^\/(transport|student\/transport|guardian\/transport)/, "transportasi"],
  [/^\/(health|safety\/counseling)/, "uks"],
  [/^\/safety/, "keselamatan"],
  [/^\/library/, "perpustakaan"],
  [/^\/facilities/, "fasilitas"],
  [/^\/maintenance/, "aset"],
  [/^\/(student\/|guardian\/)?extracurriculars/, "ekskul"],
  [/^\/academics/, "akademik"],
  [/^\/teacher/, "pegawai"],
  [/^\/staff/, "pegawai"],
  [/^\/student/, "siswa"],
  [/^\/(messages|management)/, "command"],
  [/^\/admin\/dashboard/, "command"],
  [/^\/admin\/employees/, "pegawai"],
  [/^\/admin\/school/, "fasilitas"],
  [/^\/admin\/staff-schedule/, "pegawai"],
  [/^\/admin\/academic-years/, "akademik"],
  [/^\/admin\/audit/, "command"],
  [/^\/admin\//, "admin"],
  [/^\/guardian/, "wali"],
  [/^\/me/, "siswa"],
  [/^\/dashboard/, "command"],
];

export function moduleFor(pathname: string): ModuleKey {
  return ROUTES.find(([re]) => re.test(pathname))?.[1] ?? "admin";
}
