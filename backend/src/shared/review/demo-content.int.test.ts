import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { signAccessToken } from '../auth/jwt.js';
import { prisma } from '../db/prisma.js';
import { authHeader, createTestUser, deleteTestUsers, startTestApp, type TestUser } from '../../test/integration.js';
import { DEMO_EMAIL_DOMAIN, DEMO_ROOM_SLUG, removeReviewContent, seedReviewContent } from './demo-content.js';

// iOS 1.0 launch, Task 2: App Review demo content is visible ONLY to the review
// account. A real user must see zero demo users, rooms or messages on every endpoint
// that lists other people or their content, and can't reach them by id either.

const REVIEWER_EMAIL = process.env.REVIEW_ACCOUNT_EMAIL!; // set in vitest.integration.config.ts

let app: FastifyInstance;
let reviewer: TestUser;
let realUser: TestUser;
let demoUserIds: string[];
let demoRoomId: string;
let amaraId: string;
let kabeloId: string;

const get = (user: TestUser, url: string) => app.inject({ method: 'GET', url, headers: authHeader(user) });
const post = (user: TestUser, url: string, payload?: object) =>
  app.inject({ method: 'POST', url, headers: authHeader(user), payload });

/** Every GET a user's app makes that lists other people or their content. */
function listingEndpoints() {
  return [
    '/matching/candidates',
    '/matching/vibes',
    '/matching/stats',
    '/messaging/conversations',
    '/rooms/list',
    '/events/upcoming',
    '/moderation/blocked',
    '/referrals/me',
  ];
}

function leaks(body: string): string[] {
  const found = [...demoUserIds, demoRoomId, DEMO_ROOM_SLUG, DEMO_EMAIL_DOMAIN, 'Sample profile', 'Coffee & Culture'].filter(
    (needle) => body.includes(needle)
  );
  return found;
}

beforeAll(async () => {
  app = await startTestApp();
  await seedReviewContent(prisma, { reviewerEmail: REVIEWER_EMAIL, city: 'Soweto' });

  const reviewerRow = await prisma.user.findUniqueOrThrow({ where: { email: REVIEWER_EMAIL } });
  reviewer = { id: reviewerRow.id, email: REVIEWER_EMAIL, token: signAccessToken(reviewerRow.id, REVIEWER_EMAIL) };
  realUser = await createTestUser({ displayName: 'Real person', city: 'Soweto' });

  const demoUsers = await prisma.user.findMany({ where: { isDemo: true }, include: { profile: true } });
  demoUserIds = demoUsers.map((u) => u.id);
  amaraId = demoUsers.find((u) => u.profile?.displayName === 'Amara')!.id;
  kabeloId = demoUsers.find((u) => u.profile?.displayName === 'Kabelo')!.id;
  demoRoomId = (await prisma.room.findUniqueOrThrow({ where: { slug: DEMO_ROOM_SLUG } })).id;
});

afterAll(async () => {
  await removeReviewContent(prisma);
  await deleteTestUsers(); // includes the review account (@int.mixit.test)
  await app.close();
});

describe('seed-review', () => {
  it('creates 12 demo users and one demo room, and is idempotent', async () => {
    expect(demoUserIds).toHaveLength(12);
    await seedReviewContent(prisma, { reviewerEmail: REVIEWER_EMAIL, city: 'Soweto' });
    expect(await prisma.user.count({ where: { isDemo: true } })).toBe(12);
    expect(await prisma.room.count({ where: { isDemo: true } })).toBe(1);
    // Refresh ids after the re-seed.
    const demoUsers = await prisma.user.findMany({ where: { isDemo: true }, include: { profile: true } });
    demoUserIds = demoUsers.map((u) => u.id);
    amaraId = demoUsers.find((u) => u.profile?.displayName === 'Amara')!.id;
    kabeloId = demoUsers.find((u) => u.profile?.displayName === 'Kabelo')!.id;
    demoRoomId = (await prisma.room.findUniqueOrThrow({ where: { slug: DEMO_ROOM_SLUG } })).id;
    // The review account itself is a real (non-demo) account.
    expect((await prisma.user.findUniqueOrThrow({ where: { email: REVIEWER_EMAIL } })).isDemo).toBe(false);
  });
});

describe('a real user sees zero demo content', () => {
  it('on every listing endpoint', async () => {
    for (const url of listingEndpoints()) {
      const res = await get(realUser, url);
      expect(res.statusCode, url).toBe(200);
      expect(leaks(res.body), url).toEqual([]);
    }
  });

  it('cannot open demo profiles, the demo room or its messages by id', async () => {
    for (const id of demoUserIds) {
      expect((await get(realUser, `/profiles/${id}`)).statusCode).toBe(404);
    }
    expect((await get(realUser, `/rooms/${demoRoomId}/messages`)).statusCode).toBe(404);
    expect((await post(realUser, `/rooms/join/${demoRoomId}`)).statusCode).toBe(404);
    expect((await post(realUser, `/rooms/${demoRoomId}/messages`, { content: 'hi' })).statusCode).toBe(404);
    expect(await prisma.roomMembership.count({ where: { roomId: demoRoomId, userId: realUser.id } })).toBe(0);
  });

  it('cannot vibe or message demo users, and a thread shows no demo identity', async () => {
    expect((await post(realUser, '/matching/vibe', { toUserId: amaraId })).statusCode).toBe(404);
    expect((await post(realUser, '/messaging/messages', { recipientId: amaraId, content: 'hi' })).statusCode).toBe(404);
    const thread = await get(realUser, `/messaging/thread/${amaraId}`);
    expect(leaks(thread.body.replace(amaraId, ''))).toEqual([]);
    expect(thread.body).not.toContain('Amara');
  });

  it('still sees real users (the filter only removes demo content)', async () => {
    const other = await createTestUser({ displayName: 'Another real person', city: 'Soweto' });
    const res = await get(realUser, '/matching/candidates');
    const ids = (res.json() as { candidates: { userId?: string; id?: string }[] }).candidates.map((c) => c.userId ?? c.id);
    expect(ids).toContain(other.id);
  });
});

describe('the review account sees the demo content', () => {
  it('has demo profiles in Discover', async () => {
    const res = await get(reviewer, '/matching/candidates');
    expect(res.statusCode).toBe(200);
    const ids = (res.json() as { candidates: { userId?: string; id?: string }[] }).candidates.map((c) => c.userId ?? c.id);
    // Amara is already a mutual vibe, so 11 of the 12 are candidates.
    expect(ids.filter((id) => demoUserIds.includes(id!)).length).toBeGreaterThanOrEqual(10);
  });

  it('has the demo room with ~15 messages', async () => {
    const rooms = (await get(reviewer, '/rooms/list')).json() as { rooms: { id: string; joined: boolean }[] };
    expect(rooms.rooms.find((r) => r.id === demoRoomId)?.joined).toBe(true);
    const messages = (await get(reviewer, `/rooms/${demoRoomId}/messages`)).json() as { messages: unknown[] };
    expect(messages.messages.length).toBe(15);
  });

  it('has an existing chat and an incoming vibe, and can message and open demo profiles', async () => {
    const convos = (await get(reviewer, '/messaging/conversations')).json() as {
      conversations: { peerUserId?: string; userId?: string; id?: string }[];
    };
    expect(JSON.stringify(convos)).toContain(amaraId);
    const vibes = await get(reviewer, '/matching/vibes');
    expect(vibes.body).toContain(kabeloId);
    expect((await get(reviewer, `/profiles/${kabeloId}`)).statusCode).toBe(200);
    expect((await post(reviewer, '/messaging/messages', { recipientId: amaraId, content: 'See you there!' })).statusCode).toBe(200);
    const thread = await get(reviewer, `/messaging/thread/${amaraId}`);
    expect(thread.body).toContain('Amara');
  });
});

describe('--remove', () => {
  it('deletes all demo users and rooms but keeps the review account and real users', async () => {
    const removed = await removeReviewContent(prisma);
    expect(removed.users).toBe(12);
    expect(removed.rooms).toBe(1);
    expect(await prisma.user.count({ where: { isDemo: true } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { email: REVIEWER_EMAIL } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: realUser.id } })).not.toBeNull();
    expect(await prisma.message.count({ where: { OR: [{ senderId: { in: demoUserIds } }, { recipientId: { in: demoUserIds } }] } })).toBe(0);
  });
});
