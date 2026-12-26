import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "@/lib/fetchJson";

afterEach(() => vi.unstubAllGlobals());

const respond = (body: unknown, status: number) =>
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));

describe("fetchJson", () => {
  it("returns the body of a successful response, including an empty list", async () => {
    respond({ leads: [] }, 200);
    await expect(fetchJson("/api/leads")).resolves.toEqual({ leads: [] });
  });

  it.each([401, 403, 500])("throws on %i even when the body is valid JSON", async (status) => {
    respond({ error: "nope" }, status);
    await expect(fetchJson("/api/leads")).rejects.toThrow(String(status));
  });
});
