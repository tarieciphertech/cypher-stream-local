import { Router, type IRouter } from "express";
import { execFile } from "node:child_process";
import path from "node:path";

const router: IRouter = Router();
const scannerService = "cypher-stream-media-scan.service";
const scannerTimer = "cypher-stream-media-scan.timer";

const runSystemCommand = (command: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile(command, args, { timeout: 6000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr.trim() || error.message));
        return;
      }
      resolve(stdout.trim());
    });
  });

const parseProperties = (output: string) =>
  Object.fromEntries(output.split("\n").map((line) => {
    const separator = line.indexOf("=");
    return separator < 0 ? [line, ""] : [line.slice(0, separator), line.slice(separator + 1)];
  }));

router.get("/admin/scanner-status", async (_req, res) => {
  try {
    const [timerOutput, timerListOutput, serviceOutput, journal] = await Promise.all([
      runSystemCommand("systemctl", ["show", scannerTimer, "--no-pager",
        "--property=LoadState,ActiveState,SubState,NextElapseUSecRealtime"]),
      runSystemCommand("systemctl", ["list-timers", "--all", "--no-legend", "--no-pager", scannerTimer]),
      runSystemCommand("systemctl", ["show", scannerService, "--no-pager",
        "--property=LoadState,ActiveState,SubState,Result,ExecMainStatus,ExecMainStartTimestamp,ExecMainExitTimestamp"]),
      runSystemCommand("journalctl", ["-u", scannerService, "-n", "300", "--no-pager", "-o", "short-iso"]),
    ]);

    const timer = parseProperties(timerOutput);
    const service = parseProperties(serviceOutput);
    const summaries = journal.match(/Summary: discovered=\d+, processed=\d+, existing_titles=\d+, new_titles=\d+, recent=\d+, review=\d+, failed=\d+\./g) ?? [];
    const summary = summaries.at(-1) ?? null;
    const summaryValues = summary
      ? Object.fromEntries([...summary.matchAll(/(discovered|processed|existing_titles|new_titles|recent|review|failed)=(\d+)/g)]
          .map((match) => [match[1], Number(match[2])]))
      : null;
    const timerAvailable = timer.LoadState === "loaded";
    const timerActive = timer.ActiveState === "active";
    const timerListFields = timerListOutput.trim().split(/\s+/);
    const listedNextRun = timerListFields.length >= 4 && timerListFields[0] !== "n/a" && timerListFields[0] !== "-"
      ? timerListFields.slice(0, 4).join(" ")
      : null;
    const propertyNextRun = timer.NextElapseUSecRealtime && timer.NextElapseUSecRealtime !== "n/a"
      ? timer.NextElapseUSecRealtime
      : null;
    const serviceAvailable = service.LoadState === "loaded";
    const lastResult = service.Result || "unknown";
    const lastExitCode = service.ExecMainStatus === "n/a" ? null : Number(service.ExecMainStatus);

    res.json({
      available: timerAvailable && serviceAvailable,
      timer: {
        active: timerActive,
        state: timer.ActiveState || "unknown",
        nextRun: propertyNextRun ?? listedNextRun,
      },
      lastRun: {
        startedAt: service.ExecMainStartTimestamp && service.ExecMainStartTimestamp !== "n/a"
          ? service.ExecMainStartTimestamp : null,
        finishedAt: service.ExecMainExitTimestamp && service.ExecMainExitTimestamp !== "n/a"
          ? service.ExecMainExitTimestamp : null,
        result: lastResult,
        exitCode: Number.isFinite(lastExitCode) ? lastExitCode : null,
        successful: lastResult === "success" && lastExitCode === 0,
        summary,
        counts: summaryValues,
      },
      recentFailures: journal.split("\n")
        .filter((line) => /(?:\\bfailed\\b(?!\\s*=\\s*0\\b)|\\berror\\b|\\bexception\\b|\\bffprobe\\b)/i.test(line))
        .slice(-5),
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    res.status(503).json({
      available: false,
      error: "Unable to read live systemd scanner status",
      detail: error instanceof Error ? error.message : "System status command failed",
    });
  }
});

router.post("/admin/scan", (_req, res) => {
  const script = path.resolve(process.cwd(), "scripts/scan-media.mjs");

  execFile(process.execPath, [script], {
    env: process.env,
    timeout: 15 * 60 * 1000,
    maxBuffer: 2 * 1024 * 1024,
  }, (error, stdout, stderr) => {
    if (stdout) console.log(stdout.trim());
    if (stderr) console.warn(stderr.trim());

    if (error) {
      res.status(500).json({
        ok: false,
        error: "Media scan failed",
        details: stderr.trim() || error.message,
      });
      return;
    }

    res.json({
      ok: true,
      output: stdout.trim(),
    });
  });
});

export default router;
