/**
 * App Review demo content (run via `prisma/seed-review.ts`).
 *
 * Apple/Google reviewers sign in with REVIEW_ACCOUNT_EMAIL and need a working app:
 * profiles in Discover, a room with messages, a chat and an incoming vibe. Real users
 * must never see invented people, so every demo user and room is flagged `isDemo`,
 * and the API only shows them to the review account (`visibleUserFilterFor`,
 * `visibleRoomFilterFor`, `canSeeDemoContent` in shared/moderation/actions.ts).
 *
 * Demo profiles have no photos (the app shows an initial avatar), so no images of
 * real people are used. Bios say they are sample profiles.
 */
import type { PrismaClient } from '@prisma/client';

import { snapCoordinate } from '../location/privacy.js';

/** Reserved TLD (RFC 2606): these addresses can never belong to a real person. */
export const DEMO_EMAIL_DOMAIN = '@review-demo.mixit.invalid';
export const DEMO_ROOM_SLUG = 'app-review-lounge';

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  soweto: { lat: -26.2485, lng: 27.854 },
  johannesburg: { lat: -26.2041, lng: 28.0473 },
  jhb: { lat: -26.2041, lng: 28.0473 },
  pretoria: { lat: -25.7479, lng: 28.2293 },
  durban: { lat: -29.8587, lng: 31.0218 },
  'cape town': { lat: -33.9249, lng: 18.4241 },
};
const DEFAULT_CITY = 'Johannesburg';

const DEMO_PEOPLE = [
  { name: 'Amara', age: 26, gender: 'female', interests: ['amapiano', 'coffee', 'dancing', 'travel'], intents: ['dating', 'friendship'] },
  { name: 'Kabelo', age: 29, gender: 'male', interests: ['football', 'braai', 'business', 'gym'], intents: ['networking', 'friendship'] },
  { name: 'Lindiwe', age: 24, gender: 'female', interests: ['art', 'photography', 'jazz', 'reading'], intents: ['friendship'] },
  { name: 'Tebogo', age: 31, gender: 'male', interests: ['hiking', 'cooking', 'coffee', 'travel'], intents: ['something serious', 'dating'] },
  { name: 'Nandi', age: 27, gender: 'female', interests: ['fashion', 'amapiano', 'gym', 'dancing'], intents: ['dating'] },
  { name: 'Sello', age: 33, gender: 'male', interests: ['coding', 'gaming', 'coffee', 'business'], intents: ['networking'] },
  { name: 'Zinhle', age: 25, gender: 'female', interests: ['reading', 'church', 'cooking', 'hiking'], intents: ['something serious'] },
  { name: 'Musa', age: 28, gender: 'male', interests: ['kwaito', 'amapiano', 'football', 'braai'], intents: ['friendship', 'dating'] },
  { name: 'Ofentse', age: 30, gender: 'other', interests: ['photography', 'travel', 'art', 'coffee'], intents: ['friendship', 'networking'] },
  { name: 'Lesedi', age: 23, gender: 'female', interests: ['dancing', 'fashion', 'jazz', 'coffee'], intents: ['dating', 'friendship'] },
  { name: 'Themba', age: 35, gender: 'male', interests: ['business', 'reading', 'gym', 'hiking'], intents: ['something serious'] },
  { name: 'Karabo', age: 26, gender: 'other', interests: ['gaming', 'coding', 'kwaito', 'cooking'], intents: ['friendship'] },
] as const;

const ROOM_LINES = [
  'Morning everyone! Who is going to the market this weekend?',
  'I found a great coffee spot near the taxi rank, will share the name later',
  'Any amapiano playlists you are loving right now?',
  'Welcome to the new people in the room 👋',
  'Hiking at Klipriviersberg on Saturday, anyone keen?',
  'That braai last week was lekker, we should do it again',
  'Does anyone know a good salon in town?',
  'Big game tonight! Who are you supporting?',
  'Just finished a great book, recommendations welcome',
  'Remember to meet in public places for first meetups, stay safe!',
  'The new jazz night on Thursdays is worth checking out',
  'Anyone into photography? Golden hour has been beautiful lately',
  'Sharp sharp, see you all at the meetup',
  'Who else is working from a café today?',
  'Have a great evening everyone ✨',
];

const DM_LINES: { fromReviewer: boolean; text: string }[] = [
  { fromReviewer: false, text: 'Hi! Thanks for the vibe 😊' },
  { fromReviewer: true, text: 'Hey Amara! Your profile says you love coffee too' },
  { fromReviewer: false, text: 'Yes! Have you tried any of the spots in Maboneng?' },
  { fromReviewer: true, text: 'Not yet, any recommendations?' },
  { fromReviewer: false, text: 'There is a small place with amazing flat whites. Maybe we can check it out with the group from the room?' },
  { fromReviewer: false, text: 'No pressure, just let me know 🙂' },
];

export type ReviewSeedResult = {
  reviewerId: string;
  city: string;
  demoUsers: number;
  roomMessages: number;
  directMessages: number;
};

function titleCase(value: string) {
  return value.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The first LAUNCH_CITIES entry (so gating lets the reviewer in), else Johannesburg. */
export function reviewCity(launchCitiesEnv = process.env.LAUNCH_CITIES ?? ''): string {
  const first = launchCitiesEnv.split(',').map((c) => c.trim()).find(Boolean);
  return first ? titleCase(first) : DEFAULT_CITY;
}

/** Deletes all demo users (cascading their profiles, messages, vibes, memberships) and demo rooms. */
export async function removeReviewContent(prisma: PrismaClient): Promise<{ users: number; rooms: number }> {
  const rooms = await prisma.room.deleteMany({ where: { isDemo: true } });
  const users = await prisma.user.deleteMany({ where: { isDemo: true } });
  return { users: users.count, rooms: rooms.count };
}

/** Idempotent: removes previous demo content, then recreates it for `reviewerEmail`. */
export async function seedReviewContent(
  prisma: PrismaClient,
  options: { reviewerEmail: string; city?: string; now?: Date }
): Promise<ReviewSeedResult> {
  const reviewerEmail = options.reviewerEmail.trim().toLowerCase();
  if (!reviewerEmail) throw new Error('reviewerEmail is required');
  if (reviewerEmail.endsWith(DEMO_EMAIL_DOMAIN)) throw new Error('The review account cannot be a demo user');
  const city = options.city ?? reviewCity();
  const coords = CITY_COORDS[city.toLowerCase()] ?? CITY_COORDS[DEFAULT_CITY.toLowerCase()];
  const now = options.now ?? new Date();
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

  await removeReviewContent(prisma);

  // ---- The review account (real account, not a demo user) with a complete profile ----
  const reviewer = await prisma.user.upsert({
    where: { email: reviewerEmail },
    update: { bannedAt: null, heldAt: null, isDemo: false },
    create: { email: reviewerEmail, termsAcceptedAt: now },
  });
  const reviewerProfile = {
    displayName: 'App Reviewer',
    age: 30,
    gender: 'other',
    bio: 'Review account. Explore Discover, Rooms and Chats.',
    city,
    locationLat: snapCoordinate(coords.lat),
    locationLng: snapCoordinate(coords.lng),
    interests: ['coffee', 'amapiano', 'hiking', 'travel'],
    intents: ['friendship', 'dating'],
    completedAt: now,
    lastActive: now,
  };
  await prisma.profile.upsert({
    where: { userId: reviewer.id },
    update: reviewerProfile,
    create: { userId: reviewer.id, ...reviewerProfile },
  });

  // ---- 12 demo profiles in the review city (~0–5 km around the centre) ----
  const demoIds: string[] = [];
  for (const [i, person] of DEMO_PEOPLE.entries()) {
    const jitterLat = (((i * 37) % 9) - 4) * 0.01;
    const jitterLng = (((i * 53) % 9) - 4) * 0.01;
    const user = await prisma.user.create({
      data: {
        email: `${person.name.toLowerCase()}${DEMO_EMAIL_DOMAIN}`,
        isDemo: true,
        termsAcceptedAt: now,
        profile: {
          create: {
            displayName: person.name,
            age: person.age,
            gender: person.gender,
            bio: `Sample profile. Into ${person.interests.slice(0, 2).join(' and ')}.`,
            city,
            locationLat: snapCoordinate(coords.lat + jitterLat),
            locationLng: snapCoordinate(coords.lng + jitterLng),
            interests: [...person.interests],
            intents: [...person.intents],
            completedAt: minutesAgo(60 * 24 * (i + 1)),
            lastActive: minutesAgo(i * 17),
          },
        },
      },
    });
    demoIds.push(user.id);
  }

  // ---- Reviewer-only room with ~15 messages from demo users ----
  const room = await prisma.room.create({
    data: {
      slug: DEMO_ROOM_SLUG,
      name: 'Coffee & Culture',
      emoji: '☕',
      city,
      description: 'Café spots, music and weekend plans',
      isDemo: true,
    },
  });
  await prisma.roomMembership.createMany({
    data: [reviewer.id, ...demoIds.slice(0, 8)].map((userId) => ({ roomId: room.id, userId })),
    skipDuplicates: true,
  });
  await prisma.roomMessage.createMany({
    data: ROOM_LINES.map((content, i) => ({
      roomId: room.id,
      userId: demoIds[i % 8],
      content,
      createdAt: minutesAgo((ROOM_LINES.length - i) * 11),
    })),
  });

  // ---- A mutual vibe + existing chat with Amara, and an incoming vibe from Kabelo ----
  const [amara, kabelo] = demoIds;
  await prisma.vibe.createMany({
    data: [
      { fromUserId: amara, toUserId: reviewer.id, createdAt: minutesAgo(180), matchedAt: minutesAgo(120) },
      { fromUserId: reviewer.id, toUserId: amara, createdAt: minutesAgo(120), matchedAt: minutesAgo(120) },
      { fromUserId: kabelo, toUserId: reviewer.id, createdAt: minutesAgo(30) },
    ],
    skipDuplicates: true,
  });
  await prisma.message.createMany({
    data: DM_LINES.map((line, i) => {
      const createdAt = minutesAgo((DM_LINES.length - i) * 9);
      const isLast = i === DM_LINES.length - 1;
      return {
        senderId: line.fromReviewer ? reviewer.id : amara,
        recipientId: line.fromReviewer ? amara : reviewer.id,
        content: line.text,
        createdAt,
        readAt: isLast ? null : createdAt, // newest incoming message stays unread
      };
    }),
  });

  return {
    reviewerId: reviewer.id,
    city,
    demoUsers: demoIds.length,
    roomMessages: ROOM_LINES.length,
    directMessages: DM_LINES.length,
  };
}
