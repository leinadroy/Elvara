import type { MyDuty } from "@smart-school/contracts";

/** Pos tempat petugas sedang bertugas (koordinator: semua pos aktif). */
export function activePosts(duty: MyDuty, options: { id: string; name: string }[]) {
  if (duty.coordinator) return options;
  const seen = new Map<string, string>();
  for (const p of duty.posts) if (p.current) seen.set(p.id, p.name);
  return [...seen.entries()].map(([id, name]) => ({ id, name }));
}

export const todayJakarta = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
