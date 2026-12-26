import { indiaDay } from "@/lib/payments";

/** "2026-27" for any day from 1 April 2026 to 31 March 2027, in India. */
export function financialYear(date: Date | string): string {
  const day = indiaDay(date);
  const start = day.getUTCMonth() >= 3 ? day.getUTCFullYear() : day.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
