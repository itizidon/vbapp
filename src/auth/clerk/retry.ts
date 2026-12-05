/** Bounded retries for Clerk rate limits. Never log request bodies or metadata. */
export async function clerkRetry<T>(
  work: () => Promise<T>,
  pause: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      const e = error as { status?: number; retryAfter?: number };
      if (e.status !== 429 || attempt >= 3) throw error;
      await pause(
        Math.min(
          5000,
          Math.max(1000, Number(e.retryAfter || 2 ** attempt) * 1000),
        ),
      );
    }
  }
}
