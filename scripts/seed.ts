import { config } from "dotenv";
// Honour an already-exported MONGODB_URI (how this is run against a
// non-local database) instead of letting .env.local overwrite it.
config({ path: ".env.local", override: false });
import { connectAndAnnounce } from "./announceDb";

async function seed() {
  const bcrypt = (await import("bcryptjs")).default;
  const { User } = await import("@/models/User");
  const { DEFAULT_ROLE_PERMISSIONS } = await import("@/lib/permissions");

  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD must be set in the environment");
  }

  const { mongoose } = await connectAndAnnounce("seed admin user");

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    console.log(`Admin user ${email} already exists, skipping.`);
    await mongoose.disconnect();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  // Permissions MUST be written explicitly. Access is decided by the user's
  // own `permissions` array, not by the role, and the auth callback draws a
  // hard distinction between the field being ABSENT (never migrated — fall
  // back to the role template) and being an EMPTY ARRAY (an admin
  // deliberately revoked everything — honour it).
  //
  // Omitting it here does not leave it absent: the schema declares
  // `default: []`, so Mongoose persists an empty array and the very first
  // admin signs in holding nothing — locked out of the screen that could
  // grant it back. The role template is what this account is meant to start
  // with, so state it.
  const permissions = [...DEFAULT_ROLE_PERMISSIONS.admin];

  await User.create({
    name: "Admin",
    email: email.toLowerCase(),
    passwordHash,
    role: "admin",
    permissions,
    mustChangePassword: false,
    status: "active",
  });

  console.log(`Admin user ${email} created with ${permissions.length} permissions.`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
