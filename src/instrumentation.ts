/** Runs once when the server starts. Scheduled reports and email need a clock, not a visitor. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJobs } = await import("./server/jobs");
    startJobs();
  }
}
