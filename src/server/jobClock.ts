/** Keep the minute timer local when the one web process has no pending work.
 * A request during a sweep must not lose its wake-up when the sweep finishes.
 */
export function jobClock() {
  let needed = true, busy = false;
  return {
    wake() { needed = true; },
    async tick(check: () => Promise<boolean>) {
      if (busy || !needed) return;
      busy = true;
      needed = false;
      try {
        if (await check()) needed = true;
      } catch (e) {
        needed = true;
        throw e;
      } finally { busy = false; }
    },
  };
}

// Instrumentation and request handlers are compiled as separate Next.js entries.
const g = globalThis as unknown as { __leforiClock?: ReturnType<typeof jobClock> };
export const clock = g.__leforiClock ??= jobClock();
