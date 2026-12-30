import { ArrowUpRight, CircleHelp, X } from "lucide-react";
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

export function HelpCentrePanel({ onClose }: { onClose: () => void }) {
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
            <p className="mt-1 text-xs text-[#85848f]">Review API, catalogue and automatic scanner status.</p>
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
