/** Retry only idempotent reads, once, on transient transport/server failures. */
export async function retryRead<T>(
  read: () => Promise<T>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const e = error as { code?: string; status?: number } | null;
    if (!(e && (e.code === "NETWORK" || e.code === "TIMEOUT" || (typeof e.status === "number" && e.status >= 500 && e.status < 600)))) throw error;
    await wait(750);
    return read();
  }
}
