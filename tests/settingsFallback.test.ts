import { afterEach, describe, expect, it, vi } from "vitest";
import { Setting } from "@/models/Setting";
import { DEFAULT_LISTS } from "@/lib/lists";
import { DEFAULT_BUSINESS } from "@/lib/businessSettings";

const connect = vi.fn(async () => {});
vi.mock("@/lib/db", () => ({ connectDB: () => connect() }));
const { getClientSettings, getSettings, readSetting } = await import("@/lib/settings.server");

const saved = (rows: unknown[]) =>
  vi.spyOn(Setting, "find").mockReturnValue({ lean: async () => rows } as never);

afterEach(() => {
  vi.restoreAllMocks();
  connect.mockImplementation(async () => {});
});

describe("settings when they can't be read", () => {
  it("falls back to today's lists and values", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    connect.mockRejectedValueOnce(new Error("no database"));
    expect(await getSettings()).toEqual({ lists: DEFAULT_LISTS, business: DEFAULT_BUSINESS });
  });

  it("uses today's values when nothing has been saved", async () => {
    saved([]);
    expect(await getSettings()).toEqual({ lists: DEFAULT_LISTS, business: DEFAULT_BUSINESS });
  });

  it("ignores a damaged document instead of failing", async () => {
    saved([{ key: "list:source", value: "nonsense" }, { key: "business", value: 7 }]);
    expect(await getSettings()).toEqual({ lists: DEFAULT_LISTS, business: DEFAULT_BUSINESS });
  });

  it("does not send the forecast percentages to every browser", async () => {
    saved([]);
    expect(Object.keys(await getClientSettings()).sort()).toEqual(["company", "lists", "stagePercents", "stuckDays"]);
  });

  it("an edit fails rather than starting from today's lists", async () => {
    vi.spyOn(Setting, "findOne").mockReturnValue({
      session: () => ({ lean: async () => { throw new Error("no database"); } }),
    } as never);
    await expect(readSetting("list:source")).rejects.toThrow("no database");
  });
});
