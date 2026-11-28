// Additive, repeatable migration. Existing records and tables are never removed.
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
async function main() {
  await db.$transaction(async tx => {
    await tx.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isDemo" BOOLEAN NOT NULL DEFAULT false');
    await tx.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "AccountData" ("userId" TEXT PRIMARY KEY, "data" JSONB NOT NULL, "revision" INTEGER NOT NULL DEFAULT 0, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    await tx.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "RateLimitBucket" ("key" TEXT PRIMARY KEY, "count" INTEGER NOT NULL, "resetAt" TIMESTAMP(3) NOT NULL)');
    await tx.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "RateLimitBucket_resetAt_idx" ON "RateLimitBucket" ("resetAt")');
  });
  console.log("Account storage and shared request limits are ready.");
}
main().catch(()=>{console.error("Account storage migration failed.");process.exitCode=1;}).finally(()=>db.$disconnect());
