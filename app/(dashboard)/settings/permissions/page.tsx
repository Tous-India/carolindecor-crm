import { redirect } from "next/navigation";

/**
 * The permission matrix now lives as a tab on /settings. This route is kept
 * so existing links and bookmarks resolve instead of 404ing.
 *
 * No guard needed here — the redirect target performs it, and redirects
 * before rendering anything if the user lacks permissions.manage.
 */
export default function PermissionsRedirect() {
  redirect("/settings?tab=permissions");
}
