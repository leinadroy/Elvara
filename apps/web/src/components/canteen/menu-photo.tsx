import type { MenuItemView } from "@smart-school/contracts";

/** Foto menu dari API (privat, lewat rewrite /api/v1). Tanpa foto: tidak menampilkan apa pun. */
export function MenuPhoto({ item, size = "sm" }: { item: Pick<MenuItemView, "name" | "photoUrl">; size?: "sm" | "md" }) {
  if (!item.photoUrl) return null;
  const box = size === "md" ? "size-20" : "size-14";
  // Foto disajikan API dengan sesi pengguna; optimasi gambar Next tidak dipakai.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={item.photoUrl} alt={`Foto ${item.name}`} loading="lazy" decoding="async" className={`${box} shrink-0 rounded-lg border object-cover`} />;
}
