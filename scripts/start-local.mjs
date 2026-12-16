import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
const url = "http://127.0.0.1:3000";
async function running() {
  try {
    const r = await fetch(url + "/manifest.webmanifest", {
      signal: AbortSignal.timeout(1200),
    });
    return r.ok && (await r.json()).name === "Reggio Bus Live";
  } catch {
    return false;
  }
}
if (!(await running())) {
  const server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3000",
    ],
    { stdio: "inherit" },
  );
  server.on("exit", (code) => {
    process.exitCode = code || 0;
  });
  for (let i = 0; i < 60 && !(await running()); i++) {
    if (server.exitCode !== null) break;
    await wait(250);
  }
}
if (!(await running())) {
  console.error(
    "Could not reach " + url + ". Check whether another app uses port 3000.",
  );
  process.exitCode = 1;
} else {
  console.log("Reggio Bus Live   " + url);
  if (!process.argv.includes("--no-browser"))
    spawn("explorer.exe", [url], { windowsHide: true, stdio: "ignore" }).on(
      "error",
      () => console.log("Open " + url),
    );
}
