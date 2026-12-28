/**
 * Graceful shutdown (brief 1.10). On SIGTERM/SIGINT (Fly sends one on every deploy,
 * restart or scale-down):
 *   1. stop background work (event reminders),
 *   2. app.close(): Fastify stops accepting connections and answers new requests
 *      with 503, in-flight requests finish, socket clients are disconnected (they
 *      reconnect to the new machine), then Socket.IO, Prisma and Redis close,
 *   3. flush Sentry, exit 0.
 * If that takes longer than `timeoutMs`, exit 1 anyway so the host never has to
 * SIGKILL a half-closed process. Keep `timeoutMs` below fly.toml `kill_timeout`.
 */
export type ShutdownDeps = {
  close: () => Promise<unknown>;
  stopBackgroundWork?: () => void;
  flush?: () => Promise<unknown>;
  exit: (code: number) => void;
  log: { info: (msg: string, meta?: object) => void; error: (msg: string, meta?: object) => void };
  timeoutMs: number;
};

export function createShutdown(deps: ShutdownDeps) {
  let started = false;

  return async function shutdown(signal: string): Promise<void> {
    if (started) return; // a second signal while closing changes nothing
    started = true;
    deps.log.info('Shutting down', { signal, timeoutMs: deps.timeoutMs });

    const forceExit = setTimeout(() => {
      deps.log.error('Shutdown timed out, forcing exit', { timeoutMs: deps.timeoutMs });
      deps.exit(1);
    }, deps.timeoutMs);
    forceExit.unref?.();

    try {
      deps.stopBackgroundWork?.();
      await deps.close();
      await deps.flush?.().catch(() => undefined);
      clearTimeout(forceExit);
      deps.log.info('Shutdown complete');
      deps.exit(0);
    } catch (error) {
      clearTimeout(forceExit);
      deps.log.error('Shutdown failed', { error: error instanceof Error ? error.message : String(error) });
      deps.exit(1);
    }
  };
}
