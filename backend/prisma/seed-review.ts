/**
 * App Review demo content: 12 sample profiles, a reviewer-only room with messages,
 * a chat and an incoming vibe, visible ONLY to the review account (REVIEW_ACCOUNT_EMAIL).
 * Real users never see it (see src/shared/review/demo-content.ts).
 *
 *   pnpm run db:seed-review            # create / refresh (idempotent)
 *   pnpm run db:seed-review --remove   # delete all demo users and rooms (after approval)
 *
 * In production it runs only with SEED_REVIEW_CONTENT=1, e.g. on Fly:
 *   fly ssh console -C "sh -c 'SEED_REVIEW_CONTENT=1 pnpm run db:seed-review'"
 */
import { PrismaClient } from '@prisma/client';

import { removeReviewContent, reviewCity, seedReviewContent } from '../src/shared/review/demo-content.js';

const remove = process.argv.includes('--remove');

if (process.env.NODE_ENV === 'production' && process.env.SEED_REVIEW_CONTENT !== '1') {
  console.error('Refusing to touch review demo content in production without SEED_REVIEW_CONTENT=1.');
  process.exit(1);
}

const reviewerEmail = (process.env.REVIEW_ACCOUNT_EMAIL ?? '').trim().toLowerCase();
if (!remove && !reviewerEmail) {
  console.error('REVIEW_ACCOUNT_EMAIL is not set; nothing to seed for.');
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  if (remove) {
    const removed = await removeReviewContent(prisma);
    console.log(`Removed review demo content: ${removed.users} demo users, ${removed.rooms} demo rooms.`);
    return;
  }
  const result = await seedReviewContent(prisma, { reviewerEmail, city: reviewCity() });
  console.log(
    `Seeded review demo content for the review account in ${result.city}: ${result.demoUsers} demo profiles, ` +
      `1 reviewer-only room with ${result.roomMessages} messages, 1 chat (${result.directMessages} messages), ` +
      `1 mutual vibe and 1 incoming vibe.`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
