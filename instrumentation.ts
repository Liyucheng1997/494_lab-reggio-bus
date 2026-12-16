// Load the timetable when the server starts so the first visitor does not wait for it.
export async function register() {
  // Keep the import inside this check: the edge build drops the branch and never sees node: modules.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { timetable } = await import("@/lib/source");
    void timetable();
  }
}
