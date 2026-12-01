import { io as connect } from 'socket.io-client';
import { afterAll, describe, expect, it } from 'vitest';

import { prisma } from '../db/prisma.js';
import { createTestUser, deleteTestUsers, startListeningApp } from '../../test/integration.js';

// Brief 1.10: a deploy must not hang on open WebSockets. app.close() (what SIGTERM
// triggers) has to disconnect socket clients and finish promptly.

afterAll(async () => {
  await deleteTestUsers();
});

describe('graceful shutdown', () => {
  it('app.close() finishes promptly with a connected socket client, which is disconnected', async () => {
    const { app, url } = await startListeningApp();
    const user = await createTestUser();
    const socket = connect(url, { auth: { token: user.token }, transports: ['websocket'], forceNew: true, reconnection: false });
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    const disconnected = new Promise<string>((resolve) => socket.on('disconnect', (reason) => resolve(reason)));

    const started = Date.now();
    await Promise.race([
      app.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('app.close() hung for 5 s')), 5_000)),
    ]);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(await disconnected).toBeTruthy();
    socket.close();
    // Prisma was disconnected by onClose; reconnect for the cleanup hook.
    await prisma.$connect();
  });
});
