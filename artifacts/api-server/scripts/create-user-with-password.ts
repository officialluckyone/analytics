import { db, usersTable } from "@workspace/db";
import { clerkClient } from "../src/middlewares/requireAuth";

const username = process.argv[2];
const password = process.argv[3];
const role = (process.argv[4] ?? "manager") as "manager" | "client_user";

if (!username || !password) {
  console.error("Usage: tsx create-user-with-password.ts <username> <password> [role]");
  process.exit(1);
}

async function main() {
  const clerkUser = await clerkClient.users.createUser({
    username,
    password,
    emailAddress: [`${username}@users.datalens.app`],
    skipPasswordChecks: true,
  });
  await db.insert(usersTable).values({
    id: clerkUser.id,
    username,
    role,
  });
  console.log(JSON.stringify({ id: clerkUser.id, username, role }, null, 2));
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
