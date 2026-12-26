import { describe, expect, it } from "vitest";
import {
  parseMarker,
  parseScriptFlags,
  decideScriptAccess,
  decideAppConnection,
  decideMarkerWrite,
  type Marker,
} from "@/lib/dbRole";
import { checkTarget, checkSource } from "../scripts/restoreCheckRules";

const DEV: Marker = { role: "development" };
const PROD: Marker = { role: "production" };
const none = { production: false, confirmDb: null };
const flags = (argv: string[]) => parseScriptFlags(argv);

describe("parseMarker", () => {
  it("reads a valid marker and treats anything else as none", () => {
    expect(parseMarker({ _id: "role", role: "production" })).toEqual(PROD);
    expect(parseMarker({ role: "development" })).toEqual(DEV);
    for (const bad of [null, undefined, {}, { role: "prod" }, { role: 1 }, "production"]) {
      expect(parseMarker(bad)).toBeNull();
    }
  });
});

describe("parseScriptFlags", () => {
  it("reads --production and --confirm-db", () => {
    expect(flags(["node", "x.ts", "--dry-run"])).toEqual(none);
    expect(flags(["--production", "--confirm-db=carolcrm"])).toEqual({ production: true, confirmDb: "carolcrm" });
  });
});

describe("scripts: the marker decides, not the name", () => {
  it("a development-marked database runs freely", () => {
    expect(decideScriptAccess({ dbName: "carolcrm_dev", marker: DEV, access: "write", flags: none }).ok).toBe(true);
  });

  it("the live database is refused even when it is NAMED carolcrm_dev (today's situation)", () => {
    // Unmarked, named like dev: a write is refused, whatever the name says.
    const d = decideScriptAccess({ dbName: "carolcrm_dev", marker: null, access: "write", flags: none });
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.reason).toContain("no role marker");
  });

  it("a production-marked database needs --production AND the right name", () => {
    const base = { dbName: "carolcrm", marker: PROD, access: "write" as const };
    expect(decideScriptAccess({ ...base, flags: none }).ok).toBe(false);
    expect(decideScriptAccess({ ...base, flags: flags(["--production"]) }).ok).toBe(false);
    expect(decideScriptAccess({ ...base, flags: flags(["--production", "--confirm-db=carolcrm_dev"]) }).ok).toBe(false);
    const ok = decideScriptAccess({ ...base, flags: flags(["--production", "--confirm-db=carolcrm"]) });
    expect(ok.ok).toBe(true);
    expect(ok.ok && ok.warning).toContain("PRODUCTION");
  });

  it("a production-marked database is refused even when it is NAMED like dev", () => {
    expect(decideScriptAccess({ dbName: "carolcrm_dev", marker: PROD, access: "read", flags: none }).ok).toBe(false);
  });

  it("reads of a production database need confirming too", () => {
    expect(decideScriptAccess({ dbName: "carolcrm", marker: PROD, access: "read", flags: none }).ok).toBe(false);
  });

  it("an unmarked database may be read, with a warning (the move reads the unmarked live one)", () => {
    const d = decideScriptAccess({ dbName: "carolcrm_dev", marker: null, access: "read", flags: none });
    expect(d.ok).toBe(true);
    expect(d.ok && d.warning).toContain("NO role marker");
  });

  it("--production on a development database is a mistake worth stopping", () => {
    expect(decideScriptAccess({ dbName: "carolcrm_dev", marker: DEV, access: "write", flags: flags(["--production", "--confirm-db=carolcrm_dev"]) }).ok).toBe(false);
  });
});

describe("the app on connect", () => {
  it("production: ok when marked production, otherwise logs an error but never refuses", () => {
    expect(decideAppConnection({ dbName: "carolcrm", marker: PROD, nodeEnv: "production" }).action).toBe("ok");
    for (const marker of [DEV, null]) {
      const d = decideAppConnection({ dbName: "carolcrm_dev", marker, nodeEnv: "production" });
      expect(d.action).toBe("log-error");
      expect(d.message).toContain("MISMATCH");
    }
  });

  it("production keeps its rule when VERCEL_ENV is production or unset", () => {
    for (const vercelEnv of ["production", undefined]) {
      expect(decideAppConnection({ dbName: "carolcrm", marker: PROD, nodeEnv: "production", vercelEnv }).action).toBe("ok");
      expect(decideAppConnection({ dbName: "carolcrm_dev", marker: DEV, nodeEnv: "production", vercelEnv }).action).toBe("log-error");
    }
  });

  it("preview: ok only on a development-marked database", () => {
    expect(decideAppConnection({ dbName: "carolcrm_dev", marker: DEV, nodeEnv: "production", vercelEnv: "preview" }).action).toBe("ok");
  });

  it("preview: the live database or a missing marker is logged loudly, never refused", () => {
    const cases: [string, Marker, string][] = [
      ["carolcrm", PROD, "marked production"],
      ["carolcrm_dev", null, "not marked"],
    ];
    for (const [dbName, marker, says] of cases) {
      const d = decideAppConnection({ dbName, marker, nodeEnv: "production", vercelEnv: "preview" });
      expect(d.action).toBe("log-error");
      expect(d.message).toContain("PREVIEW DATABASE ROLE MISMATCH");
      expect(d.message).toContain(says);
      expect(d.message).toContain("Preview MONGODB_URI");
    }
  });

  it("local rules ignore VERCEL_ENV", () => {
    expect(decideAppConnection({ dbName: "carolcrm_dev", marker: null, nodeEnv: "development", vercelEnv: "preview" }).action).toBe("refuse");
    expect(decideAppConnection({ dbName: "carolcrm_dev", marker: DEV, nodeEnv: "development", vercelEnv: "preview" }).action).toBe("ok");
  });

  it("dev server: only a development-marked database", () => {
    expect(decideAppConnection({ dbName: "carolcrm_dev", marker: DEV, nodeEnv: "development" }).action).toBe("ok");
    expect(decideAppConnection({ dbName: "carolcrm_dev", marker: null, nodeEnv: "development" }).action).toBe("refuse");
    expect(decideAppConnection({ dbName: "carolcrm", marker: PROD, nodeEnv: "development" }).action).toBe("refuse");
    expect(decideAppConnection({ dbName: "carolcrm", marker: PROD, nodeEnv: undefined }).action).toBe("refuse");
  });
});

describe("writing a marker", () => {
  const w = (dbName: string, existing: Marker, role: "production" | "development", confirmDb: string | null) =>
    decideMarkerWrite({ dbName, existing, role, confirmDb });

  it("needs the database named", () => {
    expect(w("carolcrm", null, "production", null).ok).toBe(false);
    expect(w("carolcrm", null, "production", "carolcrm_dev").ok).toBe(false);
    expect(w("carolcrm", null, "production", "carolcrm").ok).toBe(true);
  });

  it("never changes an existing marker", () => {
    expect(w("carolcrm", PROD, "production", "carolcrm").ok).toBe(false);
    expect(w("carolcrm_dev", PROD, "development", "carolcrm_dev").ok).toBe(false);
    expect(w("carolcrm", DEV, "production", "carolcrm").ok).toBe(false);
  });

  it("matches the role to the name", () => {
    expect(w("carolcrm_dev", null, "development", "carolcrm_dev").ok).toBe(true);
    expect(w("carolcrm_test", null, "development", "carolcrm_test").ok).toBe(true);
    expect(w("carolcrm", null, "development", "carolcrm").ok).toBe(false);
    expect(w("carolcrm_dev", null, "production", "carolcrm_dev").ok).toBe(false);
  });
});

describe("restore-check pairings", () => {
  it("move compares carolcrm_dev with carolcrm and nothing else", () => {
    expect(checkTarget("move", "")).toEqual({ ok: true, target: "carolcrm" });
    expect(checkTarget("move", "carolcrm").ok).toBe(true);
    expect(checkTarget("move", "carolcrm_restoretest_20261224").ok).toBe(false);
    expect(checkSource("move", "carolcrm_dev", "carolcrm").ok).toBe(true);
    expect(checkSource("move", "carolcrm", "carolcrm").ok).toBe(false);
    expect(checkSource("move", "test", "carolcrm").ok).toBe(false);
  });

  it("compare and drop only ever touch a temporary copy", () => {
    expect(checkTarget("compare", "carolcrm_restoretest_20261224").ok).toBe(true);
    for (const t of ["carolcrm", "carolcrm_dev", "admin", "", "carolcrm_restoretest"]) {
      expect(checkTarget("drop", t).ok).toBe(false);
    }
    expect(checkTarget("wipe", "carolcrm_restoretest_20261224").ok).toBe(false);
  });
});
