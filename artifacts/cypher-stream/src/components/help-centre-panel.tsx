import { useCallback, useEffect, useState } from "react";
import { Activity, AlertCircle, ArrowUpRight, CheckCircle2, CircleHelp, RefreshCw, X } from "lucide-react";
import { Link } from "wouter";

const helpTopics = [
  {
    question: "Why is a film or series missing?",
    answer: "The public catalogue only lists published titles with a non-empty local media file that the playback service can resolve. A catalogue record by itself is not enough. If a file was moved or deleted, it will no longer be listed as available.",
  },
  {
    question: "How do I add media?",
    answer: "Copy supported video files into the configured media directory on the Cypher-Stream server. The automatic scanner checks the library on its schedule; this interface does not upload files or start scans manually.",
  },
  {
    question: "Why might a new file not appear immediately?",
    answer: "A file is not listed until the scanner discovers it, confirms that it is stable, and can inspect it as video media. Review the latest scan summary and review queue in Operations for the reason a file was skipped.",
  },
  {
    question: "Why is a file in the review queue?",
    answer: "The scanner may be unable to identify the title or episode from its folder and filename, or media inspection may fail. Use clear title and release-year folders for films and season folders with episode numbering for series. Check the review reason in Operations before changing catalogue records.",
  },
  {
    question: "Where is My List stored?",
    answer: "My List is stored in this browser's local storage. It is specific to this browser and device; clearing browser site data also clears the saved list.",
  },
  {
    question: "What should I do if playback fails?",
    answer: "Confirm that the media file still exists on the server and that its catalogue entry has a valid source. If the problem continues, check the service and scanner information in Operations.",
  },
];

type LiveState = "checking" | "online" | "unavailable";

function StatusItem({ label, state, detail }: { label: string; state: LiveState; detail: string }) {
  const Icon = state === "online" ? CheckCircle2 : state === "unavailable" ? AlertCircle : Activity;
  const tone = state === "online" ? "text-emerald-300" : state === "unavailable" ? "text-rose-300" : "text-[#a7a5b1]";
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <Icon size={14} className={`mt-0.5 shrink-0 ${tone}`} />
      <div className="min-w-0">
        <p className="text-[11px] font-semibold text-[#e8e6df]">{label}</p>
        <p className="mt-0.5 text-[10px] leading-4 text-[#85848f]">{detail}</p>
      </div>
    </div>
  );
}

export function HelpCentrePanel({ onClose }: { onClose: () => void }) {
  const [apiState, setApiState] = useState<LiveState>("checking");
  const [catalogState, setCatalogState] = useState<LiveState>("checking");
  const [playableCount, setPlayableCount] = useState<number | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refreshStatus = useCallback(async () => {
    setRefreshing(true);
    setApiState("checking");
    setCatalogState("checking");
    const [health, catalog] = await Promise.allSettled([
      fetch("/api/healthz").then(async (response) => {
        if (!response.ok) throw new Error("API health request failed");
        return response.json() as Promise<{ status?: string }>;
      }),
      fetch("/api/catalog?limit=1&offset=0").then(async (response) => {
        if (!response.ok) throw new Error("Catalogue request failed");
        return response.json() as Promise<{ items?: unknown[]; total?: number }>;
      }),
    ]);

    setApiState(health.status === "fulfilled" && health.value.status === "ok" ? "online" : "unavailable");
    if (catalog.status === "fulfilled" && Array.isArray(catalog.value.items)) {
      setCatalogState("online");
      setPlayableCount(Number.isFinite(catalog.value.total) ? Math.max(0, Number(catalog.value.total)) : null);
    } else {
      setCatalogState("unavailable");
      setPlayableCount(null);
    }
    setCheckedAt(new Date().toISOString());
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const apiDetail = apiState === "online" ? "Health endpoint responded successfully." : apiState === "unavailable" ? "The API health endpoint did not respond successfully." : "Checking the local API…";
  const catalogDetail = catalogState === "online"
    ? playableCount === null ? "The playable catalogue responded; its total was not supplied." : `${playableCount.toLocaleString()} playable titles currently available.`
    : catalogState === "unavailable" ? "The playable catalogue could not be loaded." : "Checking the playable catalogue…";

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/10 bg-[#11121a] p-6 shadow-2xl sm:p-8" role="dialog" aria-modal="true" aria-labelledby="help-centre-title" data-testid="panel-help-centre">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="mono text-[9px] uppercase tracking-[.24em] text-[#c4e56b]">Cypher-Stream Local</p>
            <h2 id="help-centre-title" className="display mt-2 text-2xl font-bold text-[#eeebda]">Help Centre</h2>
            <p className="mt-2 text-xs leading-5 text-[#9695a2]">Practical guidance for browsing, local media and playback.</p>
          </div>
          <button type="button" aria-label="Close help centre" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 text-[#9695a2] hover:text-[#eeebda]"><X size={16} /></button>
        </div>
        <div className="mt-6 rounded-lg border border-white/[.08] bg-white/[.025] p-4" data-testid="help-live-status" aria-live="polite">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="mono text-[9px] uppercase tracking-[.2em] text-[#c4e56b]">Live diagnostics</p>
              <p className="mt-1 text-[10px] text-[#85848f]">{checkedAt ? `Checked at ${new Date(checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Waiting for first check"}</p>
            </div>
            <button type="button" onClick={() => void refreshStatus()} disabled={refreshing} className="inline-flex items-center gap-2 rounded-md border border-white/10 px-3 py-2 text-[10px] font-semibold text-[#e8e6df] hover:border-[#c4e56b]/40 disabled:opacity-50" data-testid="button-refresh-help-status">
              <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Refresh
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <StatusItem label="Streaming API" state={apiState} detail={apiDetail} />
            <StatusItem label="Playable catalogue" state={catalogState} detail={catalogDetail} />
          </div>
        </div>
        <div className="mt-7 divide-y divide-white/[.08] border-y border-white/[.08]">
          {helpTopics.map((topic) => (
            <details key={topic.question} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-[#e8e6df] marker:hidden">
                {topic.question}
                <CircleHelp size={15} className="shrink-0 text-[#c4e56b] transition-transform group-open:rotate-45" />
              </summary>
              <p className="mt-3 max-w-xl text-xs leading-6 text-[#9695a2]">{topic.answer}</p>
            </details>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-white/[.08] bg-white/[.025] p-4">
          <div>
            <p className="text-sm font-semibold text-[#eeebda]">System information</p>
            <p className="mt-1 text-xs text-[#85848f]">Open the read-only Operations dashboard for database, media and scanner telemetry.</p>
          </div>
          <Link href="/admin" onClick={onClose} className="inline-flex items-center gap-2 text-xs font-semibold text-[#e8bc71] no-underline hover:text-[#f0cb88]">Open Operations <ArrowUpRight size={13} /></Link>
        </div>
        <div className="mt-6 flex justify-end">
          <button type="button" onClick={onClose} className="rounded-lg border border-white/15 px-4 py-2.5 text-xs font-semibold text-[#e8e6df] hover:border-[#e8bc71]/50">Close</button>
        </div>
      </section>
    </div>
  );
}
