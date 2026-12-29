/**
 * GET a JSON body, throwing on any non-2xx status.
 *
 * Without the status check an error response parses like a normal one, its
 * missing list falls back to [], and a failure is shown (and cached) as
 * "no records".
 */
export async function fetchJson(url: string, signal?: AbortSignal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}
