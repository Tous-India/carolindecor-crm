/**
 * Strips connection strings and credentials from text before it is printed.
 *
 * A failed connection, a parse error or a driver stack trace can echo the
 * URI — password included — into a terminal, a log or a pasted message.
 * Every script prints errors through this, so no error can show it.
 */
export function redactSecrets(text: string): string {
  let out = text;
  const uri = process.env.MONGODB_URI;
  if (uri) out = out.split(uri).join("[MONGODB_URI]");
  return out
    .replace(/(mongodb(?:\+srv)?:\/\/)[^\s"'`]*/gi, "$1[REDACTED]")
    .replace(/(password|pwd)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1$2[REDACTED]");
}

/** The only way a script should print an error. */
export function printErrorSafely(err: unknown) {
  const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
  console.error(redactSecrets(text));
}

/**
 * Every script and verification harness must call this before doing
 * anything, so the target database is stated up front rather than assumed.
 *
 * This exists because local and production shared one database for a while:
 * verification runs wrote to production, and the only thing that would have
 * revealed it was a script saying which database it was on.
 *
 * It also enforces the database's role marker (lib/dbRole): a write to a
 * database not marked development is refused unless the command says
 * --production --confirm-db=<name>.
 */
export async function connectAndAnnounce(
  label: string,
  opts: {
    /**
     * Connect to this URI on its own connection instead of the app's shared
     * one. Needed when a script talks to two databases at once.
     */
    uri?: string;
    /** Printed alongside the database, e.g. "read-only source". */
    role?: string;
    /**
     * What the script does to this database. Defaults to "write", the
     * stricter rule. Pass "read" only for a script that never writes here —
     * see lib/dbRole for what each allows.
     */
    access?: "read" | "write";
  } = {}
) {
  const mongoose = (await import("mongoose")).default;

  let conn;
  try {
    if (opts.uri) {
      conn = await mongoose.createConnection(opts.uri, { autoIndex: false, autoCreate: false }).asPromise();
    } else {
      // Straight to Mongoose, not lib/db's connectDB: the app's connection
      // guard is for the Next server; scripts get their own rule below.
      const target = process.env.MONGODB_URI;
      if (!target) throw new Error("MONGODB_URI is not set");
      // Gated: no collections or indexes are created until the role check
      // below has passed (see lib/db GATED_CONNECT_OPTIONS).
      const { GATED_CONNECT_OPTIONS } = await import("@/lib/db");
      await mongoose.connect(target, GATED_CONNECT_OPTIONS);
      conn = mongoose.connection;
    }
  } catch (err) {
    // Re-thrown without the driver's error object, whose message, stack and
    // properties can carry the connection string.
    const name = err instanceof Error ? err.name : "Error";
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(redactSecrets(`Could not connect (${name}): ${message}`));
  }

  const uri = opts.uri ?? process.env.MONGODB_URI ?? "";
  const host = uri.match(/@([^/?]+)/)?.[1]?.split(",")[0] ?? "(unknown host)";

  // The role marker, not the name, decides what may happen here (lib/dbRole).
  // Read before the script imports any model, so a refused run never gets
  // as far as Mongoose building indexes.
  const { META_COLLECTION, MARKER_ID, parseMarker, parseScriptFlags, decideScriptAccess } =
    await import("@/lib/dbRole");
  const marker = parseMarker(
    await conn.db!.collection(META_COLLECTION).findOne({ _id: MARKER_ID } as never)
  );
  const access = opts.access ?? "write";
  const decision = decideScriptAccess({
    dbName: conn.name,
    marker,
    access,
    flags: parseScriptFlags(process.argv),
  });
  // Anything not marked development is treated as production by callers.
  const isProduction = marker?.role !== "development";

  console.log("─".repeat(64));
  console.log(`script    : ${label}`);
  if (opts.role) console.log(`role      : ${opts.role}`);
  console.log(`database  : ${conn.name}`);
  console.log(
    `marker    : ${marker ? marker.role : "NONE"}${marker?.role === "development" ? "" : "   ** TREATED AS LIVE **"}`
  );
  console.log(`access    : ${access}`);
  console.log(`host      : ${host}`);
  console.log("─".repeat(64));

  if (!decision.ok) {
    await conn.close().catch(() => {});
    if (!opts.uri) await mongoose.disconnect().catch(() => {});
    throw new Error(`REFUSED: ${decision.reason}`);
  }
  if (decision.warning) console.log(`WARNING: ${decision.warning}\n`);

  // Passed: let Mongoose build indexes and collections as usual — except for
  // reads, which must leave the database exactly as they found it.
  if (access === "write") {
    if (opts.uri) {
      conn.config.autoIndex = true;
      conn.config.autoCreate = true;
      await Promise.all(conn.modelNames().map((n) => conn.model(n).createIndexes()));
    } else {
      const { enableAutoIndexes } = await import("@/lib/db");
      await enableAutoIndexes(mongoose);
    }
  }

  return { conn, mongoose, isProduction, marker };
}

/**
 * Wraps a connection so only reads can get through.
 *
 * Announcing the target tells you where you are; this makes the wrong move
 * impossible rather than merely visible. Any write method on a collection
 * throws instead of reaching the server, so a stray insert against the
 * production snapshot fails at the call site with a stack trace.
 */
const READ_METHODS = new Set([
  "find",
  "findOne",
  "countDocuments",
  "estimatedDocumentCount",
  "distinct",
  "aggregate",
  "listIndexes",
]);

export function readOnly<T extends { collection: (name: string) => unknown; name: string }>(conn: T): T {
  return new Proxy(conn, {
    get(target, prop, receiver) {
      if (prop !== "collection") return Reflect.get(target, prop, receiver);
      return (name: string) => {
        const coll = target.collection(name) as Record<string, unknown>;
        return new Proxy(coll, {
          get(c, method, r) {
            const value = Reflect.get(c, method, r);
            if (typeof method === "string" && typeof value === "function" && !READ_METHODS.has(method)) {
              return () => {
                throw new Error(
                  `BLOCKED: "${method}" on ${target.name}.${name} — this connection is read-only.`
                );
              };
            }
            return typeof value === "function" ? value.bind(c) : value;
          },
        });
      };
    },
  }) as T;
}

/**
 * Cleanup for anything a harness created.
 *
 * Takes the ids the run actually produced — never a regex or a name prefix.
 * A pattern match silently misses whatever doesn't fit it, which is how four
 * test accounts (including an admin) survived in production: the cleanup
 * regex didn't match the emails the run had created.
 *
 * Collect ids as you create records, hand them to this, and check the
 * reported counts.
 */
export async function deleteByIds(
  conn: { collection: (name: string) => { deleteMany: (f: object) => Promise<{ deletedCount?: number }> } },
  created: Record<string, string[]>
) {
  const { Types } = await import("mongoose");
  const report: Record<string, { expected: number; deleted: number }> = {};

  for (const [collection, ids] of Object.entries(created)) {
    if (!ids.length) {
      report[collection] = { expected: 0, deleted: 0 };
      continue;
    }
    const res = await conn.collection(collection).deleteMany({
      _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
    });
    report[collection] = { expected: ids.length, deleted: res.deletedCount ?? 0 };
  }

  const shortfall = Object.entries(report).filter(([, r]) => r.deleted !== r.expected);
  console.log(
    "cleanup:",
    Object.entries(report)
      .map(([c, r]) => `${c} ${r.deleted}/${r.expected}`)
      .join(", ")
  );
  if (shortfall.length) {
    console.log(
      "WARNING: cleanup did not remove everything it created —",
      shortfall.map(([c, r]) => `${c} left ${r.expected - r.deleted}`).join(", ")
    );
  }

  return report;
}
