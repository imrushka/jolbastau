/** Runs once when the server starts: begins the CRM background loop (message retries, webhook re-processing). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startWorker } = await import("@/lib/crm/worker");
  startWorker();
}
