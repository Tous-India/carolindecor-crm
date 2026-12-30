import type { BusinessSettings } from "@/lib/businessSettings";
import type { Lists } from "@/lib/lists";

/** The settings the forms need. See components/SettingsProvider. */
export type ClientSettings = { lists: Lists } & Pick<BusinessSettings, "stagePercents" | "stuckDays" | "company">;
