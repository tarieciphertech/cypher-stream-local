import { Check, SlidersHorizontal, Trash2, X } from "lucide-react";

type PreferencesPanelProps = {
  reducedMotion: boolean;
  onReducedMotionChange: (enabled: boolean) => void;
  savedCount: number;
  onClearSaved: () => void;
  onClose: () => void;
};

export function PreferencesPanel({
  reducedMotion,
  onReducedMotionChange,
  savedCount,
  onClearSaved,
  onClose,
}: PreferencesPanelProps) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="w-full max-w-xl rounded-xl border border-white/10 bg-[#11121a] p-6 shadow-2xl sm:p-8" role="dialog" aria-modal="true" aria-labelledby="preferences-title" data-testid="panel-preferences">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="mono text-[9px] uppercase tracking-[.24em] text-[#e8bc71]">Your viewing environment</p>
            <h2 id="preferences-title" className="display mt-2 text-2xl font-bold text-[#eeebda]">Preferences</h2>
            <p className="mt-2 text-xs leading-5 text-[#9695a2]">These settings are stored in this browser on this device.</p>
          </div>
          <button type="button" aria-label="Close preferences" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 text-[#9695a2] hover:text-[#eeebda]"><X size={16} /></button>
        </div>
        <div className="mt-7 border-y border-white/[.08] py-5">
          <div className="flex items-center justify-between gap-5">
            <div>
              <p className="text-sm font-semibold text-[#eeebda]">Reduce motion</p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-[#85848f]">Limit interface animations and transitions.</p>
            </div>
            <button type="button" role="switch" aria-checked={reducedMotion} onClick={() => onReducedMotionChange(!reducedMotion)} className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${reducedMotion ? "border-[#c4e56b] bg-[#c4e56b]" : "border-white/20 bg-white/10"}`} data-testid="switch-reduced-motion">
              <span className={`absolute top-1 grid h-5 w-5 place-items-center rounded-full bg-[#11121a] transition-transform ${reducedMotion ? "translate-x-6" : "translate-x-1"}`}>{reducedMotion && <Check size={12} className="text-[#c4e56b]" />}</span>
            </button>
          </div>
          <p className="mt-2 text-[10px] text-[#6f7785]">{reducedMotion ? "Reduced motion is enabled." : "Standard motion is enabled."}</p>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[#eeebda]">My List</p>
            <p className="mt-1 text-xs text-[#85848f]">{savedCount} saved {savedCount === 1 ? "title" : "titles"} on this device.</p>
          </div>
          <button type="button" disabled={savedCount === 0} onClick={onClearSaved} className="inline-flex items-center gap-2 rounded-lg border border-rose-300/20 px-3 py-2 text-xs text-rose-200 transition hover:border-rose-300/50 disabled:cursor-not-allowed disabled:opacity-40" data-testid="button-clear-my-list"><Trash2 size={13} /> Clear My List</button>
        </div>
        <div className="mt-7 flex justify-end">
          <button type="button" onClick={onClose} className="inline-flex items-center gap-2 rounded-lg bg-[#e8bc71] px-4 py-2.5 text-xs font-bold text-[#14151d] hover:bg-[#f0cb88]"><SlidersHorizontal size={13} /> Done</button>
        </div>
      </section>
    </div>
  );
}
