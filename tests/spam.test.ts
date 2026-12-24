import { describe, expect, it } from "vitest";
import { containsLink, detectSpam } from "@/lib/spam";

const VALID = "9876543210";

describe("containsLink", () => {
  it.each([
    "Visit https://cheap-seo.example now",
    "see http://x.co",
    "www.best-deals.ru",
    "Get ranked: rankfast.xyz",
    "buy now at shop.online",
    "Check mysite.com for details",
  ])("flags %s", (text) => {
    expect(containsLink(text)).toBe(true);
  });

  it.each([
    // Things a real kitchen enquiry says.
    "Budget Rs.50000 for a 12.5ft L-shaped kitchen",
    "Around 3.5 lakh, flat in Sector 14.B",
    "Please mail me at rahul.sharma@gmail.com",
    "Need a wardrobe, 7.5 x 8 ft. Call after 6 p.m.",
    "Interested in SS 304. Mr. Gupta will visit",
    "",
  ])("does not flag %s", (text) => {
    expect(containsLink(text)).toBe(false);
  });

  it("handles missing text", () => {
    expect(containsLink(undefined)).toBe(false);
    expect(containsLink(null)).toBe(false);
  });
});

describe("detectSpam", () => {
  it("passes a genuine enquiry", () => {
    expect(
      detectSpam({ phone: VALID, name: "Rahul Sharma", message: "Need a modular kitchen, 10x8 ft" })
    ).toEqual([]);
  });

  it("flags a honeypot hit even when everything else looks real", () => {
    expect(detectSpam({ phone: VALID, name: "Rahul", honeypot: true })).toEqual(["honeypot"]);
  });

  it("flags a link in the message or the name", () => {
    expect(detectSpam({ phone: VALID, message: "visit www.spam.com" })).toEqual(["link_in_message"]);
    expect(detectSpam({ phone: VALID, name: "http://spam.example" })).toEqual(["link_in_message"]);
  });

  it("flags an invalid Indian mobile, including an empty one", () => {
    expect(detectSpam({ phone: "12345" })).toEqual(["invalid_mobile"]);
    expect(detectSpam({ phone: "" })).toEqual(["invalid_mobile"]);
  });

  it("reports every rule tripped, in a stable order", () => {
    expect(detectSpam({ phone: "123", message: "https://x.ru", honeypot: true })).toEqual([
      "honeypot",
      "link_in_message",
      "invalid_mobile",
    ]);
  });
});

describe("findLink (shown to a reviewer)", () => {
  it("returns the matched link with the rest of the word", async () => {
    const { findLink } = await import("@/lib/spam");
    expect(findLink("cheap seo at www.best-seo.xyz/offer now")).toBe("www.best-seo.xyz/offer");
    expect(findLink("visit https://spam.example.ru/a?b=1")).toBe("https://spam.example.ru/a?b=1");
  });
  it("is null for an email address and for prices", async () => {
    const { findLink } = await import("@/lib/spam");
    expect(findLink("mail me at ravi@gmail.com, budget Rs.50000")).toBeNull();
    expect(findLink(undefined)).toBeNull();
  });
});

describe("Carol's own site", () => {
  it("is not a link to flag", () => {
    expect(containsLink("I saw your kitchens on carolindecor.com, please call")).toBe(false);
    expect(containsLink("https://www.carolindecor.com/kitchens.php")).toBe(false);
  });
  it("doesn't hide another link in the same message", () => {
    expect(containsLink("I came across carolindecor.com — see https://seo-boost.xyz")).toBe(true);
    expect(containsLink("carolindecor.com.spam.ru")).toBe(true);
  });
});
