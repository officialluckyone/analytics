import { clerkClient } from "../src/middlewares/requireAuth";

const id = process.argv[2];
if (!id) {
  console.error("Usage: tsx inspect-user.ts <userId>");
  process.exit(1);
}

const u = await clerkClient.users.getUser(id);
console.log(JSON.stringify({
  id: u.id,
  username: u.username,
  twoFactorEnabled: u.twoFactorEnabled,
  totpEnabled: u.totpEnabled,
  backupCodeEnabled: u.backupCodeEnabled,
  passwordEnabled: u.passwordEnabled,
  emailAddresses: u.emailAddresses.map((e) => ({
    email: e.emailAddress,
    verification: e.verification?.status,
  })),
  primaryEmailAddressId: u.primaryEmailAddressId,
}, null, 2));
process.exit(0);
