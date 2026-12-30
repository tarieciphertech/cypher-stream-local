import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  Home,
  Info,
  Menu,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Tv,
  X,
} from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Title } from './data';
import { PreferencesPanel } from '@/components/preferences-panel';
import { HelpCentrePanel } from '@/components/help-centre-panel';
import AdminStudio from '@/pages/admin-studio';
import WatchPage from '@/pages/watch';
import NotFound from '@/pages/not-found';
import { Link, Route, Switch, useLocation, useRoute, Router as WouterRouter } from 'wouter';

const queryClient = new QueryClient();
type NavKey = 'home' | 'series' | 'films' | 'my-list';

const navItems: { key: NavKey; label: string; icon: typeof Home }[] = [
  { key: 'home', label: 'Home', icon: Home },
  { key: 'series', label: 'Series', icon: Tv },
  { key: 'films', label: 'Films', icon: Clapperboard },
  { key: 'my-list', label: 'My List', icon: Bookmark },
];

const savedListKey = 'cypher-saved-titles';

type CatalogGenre = { id: string; slug: string; name: string };
type CatalogTitle = {
  id: string;
  slug: string;
  name: string;
  synopsis: string | null;
  mediaType: 'film' | 'series';
  releaseYear: number | null;
  maturityRating: string | null;
  runtimeMinutes: number | null;
  status: 'draft' | 'published' | 'archived';
  posterUrl: string | null;
  backdropUrl: string | null;
  logoUrl: string | null;
  accent: string | null;
  featured: boolean;
  badge: string | null;
  genres: CatalogGenre[];
  sourceUrl: string | null;
  hasPlaybackSource?: boolean;
};

const formatDuration = (minutes: number | null, type: Title['type']) => {
  if (!minutes) return type === 'series' ? 'Series' : 'Runtime unavailable';
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return hours ? `${hours}h ${remaining}m` : `${remaining}m`;
};


async function fetchPlayableCatalog(): Promise<CatalogTitle[]> {
  const pageSize = 100;
  const items: CatalogTitle[] = [];
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;

  while (items.length < total) {
    const response = await fetch(`/api/catalog?limit=${pageSize}&offset=${offset}`);
    if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`);
    const payload = await response.json() as { items: CatalogTitle[]; total?: number };
    const page = payload.items.filter((item) => item.status === 'published' && item.hasPlaybackSource === true);
    items.push(...page);
    total = Number.isFinite(payload.total) ? Math.max(0, Number(payload.total)) : offset + payload.items.length;
    if (payload.items.length === 0) break;
    offset += payload.items.length;
  }

  return items;
}

const readLocalPlaybackState = (titleId: string) => {
  if (typeof window === 'undefined') return { progress: 0, active: false };
  const prefix = `cypher-playback-${titleId}-`;
  let highestActiveProgress = 0;
  let active = false;

  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const value = Number(window.localStorage.getItem(key));
    if (!Number.isFinite(value)) continue;

    const normalized = Math.min(100, Math.max(0, value));
    if (normalized > 0 && normalized < 100) {
      active = true;
      highestActiveProgress = Math.max(highestActiveProgress, normalized);
    }
  }

  return {
    progress: highestActiveProgress > 0 ? Math.round(highestActiveProgress * 10) / 10 : 0,
    active,
  };
};

const readLocalProgress = (titleId: string) => readLocalPlaybackState(titleId).progress;
const hasLocalPlayback = (titleId: string) => readLocalPlaybackState(titleId).active;

const catalogToTitle = (item: CatalogTitle): Title => ({
  id: item.id,
  name: item.name,
  eyebrow: item.mediaType === 'series' ? 'Cypher Series' : 'Cypher Film',
  year: item.releaseYear ?? 0,
  rating: item.maturityRating ?? 'NR',
  duration: formatDuration(item.runtimeMinutes, item.mediaType),
  type: item.mediaType,
  genres: item.genres.map((genre) => genre.name),
  description: item.synopsis || '',
  poster: item.posterUrl || '',
  backdrop: item.backdropUrl || '',
  accent: item.accent || '#e8bc71',
  slug: item.slug,
  playbackSource: item.sourceUrl || undefined,
  progress: readLocalProgress(item.id),
  hasLocalPlayback: hasLocalPlayback(item.id),
  badge: item.badge || undefined,
  featured: item.featured,
});

function BrandMark() {
  return (
    <div className="flex items-center gap-3" data-testid="brand-cypher-stream">
      <div className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-[#8b4cff]/70 bg-[#090713]">
        <img src="/brand/cypher-stream-mark.svg" alt="" aria-hidden="true" className="h-full w-full object-cover" />
      </div>
      <div className="leading-none">
        <p className="display text-[15px] font-bold tracking-[.18em] text-[#eeebda]">CYPHER</p>
        <p className="mono mt-1 text-[8px] tracking-[.36em] text-[#a68bff]">STREAM / 01</p>
      </div>
    </div>
  );
}

function NavButton({
  item,
  active,
  onSelect,
  count,
  mobile = false,
}: {
  item: (typeof navItems)[number];
  active: boolean;
  onSelect: () => void;
  count: number;
  mobile?: boolean;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      aria-label={item.label}
      onClick={onSelect}
      data-testid={`button-nav-${item.key}`}
      className={`focus-ring group relative flex items-center transition-all duration-300 ${
        mobile
          ? `flex-col gap-1.5 px-4 py-2 text-[10px] ${active ? 'text-[#e8bc71]' : 'text-[#7f7f8c]'}`
          : `w-full gap-3 rounded-xl px-3 py-3 text-left text-[12px] ${active ? 'bg-[#e8bc71]/10 text-[#e8bc71]' : 'text-[#92929d] hover:bg-white/[.04] hover:text-[#eeebda]'}`
      }`}
    >
      <Icon size={mobile ? 18 : 16} strokeWidth={active ? 2.2 : 1.7} />
      <span className={mobile ? '' : 'flex-1'}>{item.label}</span>
      {!mobile && item.key === 'my-list' && count > 0 && (
        <span className="mono rounded-full bg-[#c4e56b]/15 px-1.5 py-0.5 text-[9px] text-[#c4e56b]" data-testid="text-my-list-count">
          {count}
        </span>
      )}
      {mobile && active && <span className="absolute -bottom-0.5 h-0.5 w-5 rounded-full bg-[#e8bc71]" />}
    </button>
  );
}

function ImageCover({ title, className = '' }: { title: Title; className?: string }) {
  return (
    <div
      className={`absolute inset-0 bg-cover bg-center ${className}`}
    >
      {title.poster && (
        <img
          src={title.poster}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      )}
    </div>
  );
}

function PosterCard({
  title,
  isSaved,
  onOpen,
  onPlay,
  onToggleSaved,
}: {
  title: Title;
  isSaved: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onToggleSaved: () => void;
}) {
  return (
    <article className="title-card group min-w-[148px] max-w-[148px] flex-1 sm:min-w-[172px] sm:max-w-[172px]" data-testid={`card-title-${title.id}`}>
      <div className="sheen relative aspect-[2/3] overflow-hidden rounded-[5px] bg-[#20212b] shadow-[0_12px_30px_rgba(0,0,0,.25)]">
        <button type="button" aria-label={`Open ${title.name}`} onClick={onOpen} data-testid={`button-open-${title.id}`} className="focus-ring absolute inset-0 z-10">
          <span className="sr-only">Open {title.name}</span>
        </button>
        <ImageCover title={title} className="card-image" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-[#090a10] via-[#090a10]/50 to-transparent" />
        {title.badge && (
          <span className="absolute left-2.5 top-2.5 rounded-sm bg-[#e8bc71] px-2 py-1 text-[8px] font-extrabold uppercase tracking-[.12em] text-[#17120c]">
            {title.progress ? `${title.progress}% through` : 'New'}
          </span>
        )}
        <div className="card-actions absolute bottom-2.5 left-2.5 right-2.5 z-20 flex items-center gap-1.5">
          <button
            type="button"
            aria-label={`Play ${title.name}`}
            onClick={onPlay}
            data-testid={`button-play-${title.id}`}
            className="focus-ring grid h-8 w-8 place-items-center rounded-full bg-[#eeebda] text-[#101118] transition-transform hover:scale-105"
          >
            <Play size={13} fill="currentColor" />
          </button>
          <button
            type="button"
            aria-label={isSaved ? `Remove ${title.name} from My List` : `Add ${title.name} to My List`}
            onClick={onToggleSaved}
            data-testid={`button-save-${title.id}`}
            className="focus-ring grid h-8 w-8 place-items-center rounded-full border border-white/30 bg-[#11121a]/80 text-[#eeebda] transition-colors hover:border-[#e8bc71] hover:text-[#e8bc71]"
          >
            {isSaved ? <Check size={14} /> : <Plus size={14} />}
          </button>
          <button type="button" aria-label={`More information about ${title.name}`} onClick={onOpen} data-testid={`button-info-${title.id}`} className="focus-ring ml-auto grid h-8 w-8 place-items-center rounded-full border border-white/20 bg-[#11121a]/70 text-[#eeebda] hover:border-white/60">
            <Info size={14} />
          </button>
        </div>
        {title.progress && (
          <div className="absolute bottom-0 left-0 right-0 z-10 h-1 bg-white/20">
            <div className="h-full bg-[#c4e56b]" style={{ width: `${title.progress ?? 0}%` }} />
          </div>
        )}
      </div>
      <button type="button" onClick={onOpen} data-testid={`button-title-label-${title.id}`} className="focus-ring mt-3 block text-left">
        <p className="truncate text-[12px] font-semibold text-[#eeebda] transition-colors group-hover:text-[#e8bc71]">{title.name}</p>
        <p className="mono mt-1 truncate text-[9px] uppercase tracking-[.12em] text-[#777783]">{title.eyebrow}</p>
      </button>
    </article>
  );
}

function TitleRow({
  label,
  kicker,
  items,
  saved,
  onOpen,
  onPlay,
  onToggleSaved,
}: {
  label: string;
  kicker?: string;
  items: Title[];
  saved: Set<string>;
  onOpen: (title: Title) => void;
  onPlay: (title: Title) => void;
  onToggleSaved: (id: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  const canBack = offset > 0;
  const canForward = offset < Math.max(0, items.length - 5);
  const visible = items.slice(offset, offset + 6);
  if (!items.length) return null;
  return (
    <section className="reveal relative mt-11" data-testid={`section-row-${label.toLowerCase().replaceAll(' ', '-')}`}>
      <div className="mb-4 flex items-end justify-between">
        <div>
          {kicker && <p className="mono mb-2 text-[9px] uppercase tracking-[.24em] text-[#c4e56b]">{kicker}</p>}
          <h2 className="display text-[21px] font-bold tracking-[-.03em] text-[#eeebda] sm:text-[24px]">{label}</h2>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <button type="button" disabled={!canBack} onClick={() => setOffset(Math.max(0, offset - 1))} data-testid={`button-previous-${label}`} className="focus-ring grid h-8 w-8 place-items-center rounded-full border border-white/10 text-[#aaa9b0] transition-colors hover:border-[#e8bc71] hover:text-[#e8bc71] disabled:cursor-not-allowed disabled:opacity-30"><ChevronLeft size={15} /></button>
          <button type="button" disabled={!canForward} onClick={() => setOffset(offset + 1)} data-testid={`button-next-${label}`} className="focus-ring grid h-8 w-8 place-items-center rounded-full border border-white/10 text-[#aaa9b0] transition-colors hover:border-[#e8bc71] hover:text-[#e8bc71] disabled:cursor-not-allowed disabled:opacity-30"><ChevronRight size={15} /></button>
        </div>
      </div>
      <div className="scrollbar-none flex gap-3 overflow-x-auto pb-3 sm:gap-4">
        {visible.map((title) => (
          <PosterCard key={title.id} title={title} isSaved={saved.has(title.id)} onOpen={() => onOpen(title)} onPlay={() => onPlay(title)} onToggleSaved={() => onToggleSaved(title.id)} />
        ))}
      </div>
    </section>
  );
}

function GenreGrid({
  genres,
  onGenre,
}: {
  genres: { name: string; count: number }[];
  onGenre: (genre: string) => void;
}) {
  if (!genres.length) return null;
  const palette = ['#485a67', '#584f71', '#79534f', '#6b6747', '#405d58', '#65506a'];

  return (
    <section className="reveal reveal-delay-2 mt-14" data-testid="section-genre-exploration">
      <div className="mb-5">
        <p className="mono mb-2 text-[9px] uppercase tracking-[.24em] text-[#c4e56b]">Browse by genre</p>
        <h2 className="display text-[21px] font-bold tracking-[-.03em] text-[#eeebda] sm:text-[24px]">Find your frequency</h2>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {genres.map((genre, index) => (
          <button
            key={genre.name}
            type="button"
            onClick={() => onGenre(genre.name)}
            data-testid={`button-genre-${genre.name.toLowerCase().replaceAll(' ', '-')}`}
            className="sheen focus-ring group relative flex min-h-24 items-end overflow-hidden rounded-md border border-white/[.08] p-4 text-left transition-transform hover:-translate-y-0.5"
            style={{ background: `linear-gradient(145deg, ${palette[index % palette.length]}, #171822 78%)` }}
          >
            <span className="absolute right-3 top-2 font-mono text-3xl text-white/[.08]">{String(index + 1).padStart(2, '0')}</span>
            <span className="relative">
              <span className="block display text-[15px] font-bold text-[#f2efdc]">{genre.name}</span>
              <span className="mono mt-1 block text-[9px] uppercase tracking-[.1em] text-white/60">{genre.count} {genre.count === 1 ? 'title' : 'titles'}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function SearchEmpty({ query, onReset, onBrowse }: { query: string; onReset: () => void; onBrowse: () => void }) {
  return (
    <div className="reveal flex min-h-[56vh] flex-col items-center justify-center px-5 text-center" data-testid="empty-search-state">
      <div className="relative mb-7 grid h-24 w-24 place-items-center rounded-full border border-[#e8bc71]/30 text-[#e8bc71]">
        <div className="absolute inset-2 rounded-full border border-dashed border-[#e8bc71]/30" />
        <Search size={26} strokeWidth={1.3} />
      </div>
      <p className="mono mb-3 text-[10px] uppercase tracking-[.28em] text-[#e8bc71]">Signal not found</p>
      <h2 className="display max-w-md text-3xl font-bold tracking-[-.04em] text-[#eeebda] sm:text-4xl">Nothing in the dark for “{query}”</h2>
      <p className="mt-4 max-w-sm text-sm leading-6 text-[#9695a2]">Try a director, a mood, or something less specific. The index rewards curiosity.</p>
      <div className="mt-7 flex gap-3">
        <button type="button" onClick={onReset} data-testid="button-clear-search" className="focus-ring rounded-full bg-[#eeebda] px-5 py-2.5 text-[11px] font-bold text-[#14151d] transition-transform hover:scale-[1.03]">Clear search</button>
        <button type="button" onClick={onBrowse} data-testid="button-browse-all" className="focus-ring rounded-full border border-white/15 px-5 py-2.5 text-[11px] font-semibold text-[#eeebda] hover:border-[#e8bc71] hover:text-[#e8bc71]">Browse all</button>
      </div>
    </div>
  );
}

function MyListEmpty({ onBrowse }: { onBrowse: () => void }) {
  return (
    <div className="reveal relative flex min-h-[56vh] flex-col items-center justify-center overflow-hidden px-5 text-center" data-testid="empty-my-list-state">
      <div className="absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e8bc71]/[.04] blur-3xl" />
      <div className="relative mb-7 grid h-24 w-24 place-items-center rounded-full border border-[#c4e56b]/30 text-[#c4e56b]">
        <Bookmark size={27} strokeWidth={1.2} />
        <span className="absolute -right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-[#c4e56b] text-[#101118]"><Plus size={13} /></span>
      </div>
      <p className="mono mb-3 text-[10px] uppercase tracking-[.28em] text-[#c4e56b]">Your private index</p>
      <h2 className="display max-w-md text-3xl font-bold tracking-[-.04em] text-[#eeebda] sm:text-4xl">Keep the good ones close.</h2>
      <p className="mt-4 max-w-sm text-sm leading-6 text-[#9695a2]">Save films and series here when you are not ready to let them disappear into the night.</p>
      <button type="button" onClick={onBrowse} data-testid="button-discover-titles" className="focus-ring mt-7 rounded-full bg-[#e8bc71] px-5 py-2.5 text-[11px] font-bold text-[#14151d] transition-transform hover:scale-[1.03]">Discover something</button>
    </div>
  );
}

function DetailPanel({ title, isSaved, onClose, onPlay, onToggleSaved }: { title: Title; isSaved: boolean; onClose: () => void; onPlay: () => void; onToggleSaved: () => void }) {
  const progress = title.progress ?? 0;
  const progressLabel = progress > 0 ? `${progress}% watched` : 'Not started';
  return (
    <div className="detail-backdrop" role="dialog" aria-modal="true" aria-label={`${title.name} details`} data-testid="detail-overlay">
      <button type="button" aria-label="Close details" onClick={onClose} data-testid="button-close-details" className="detail-dismiss-layer" />
      <section className="detail-panel reveal" data-testid="detail-panel">
        <div className="detail-hero">
          <div className="detail-hero-art" style={title.backdrop ? { backgroundImage: `url(${title.backdrop})` } : undefined} />
          <div className="detail-hero-vignette" />
          <div className="detail-scanline" />
          <button type="button" aria-label="Close title details" onClick={onClose} data-testid="button-close-details-top" className="focus-ring detail-close"><X size={16} /></button>
          <div className="detail-hero-copy">
            <p className="mono detail-kicker">{title.type === 'series' ? 'Series transmission' : 'Feature transmission'}</p>
            <h2 className="display detail-title">{title.name}</h2>
            <div className="detail-meta">
              <span className="detail-signal">{title.rating}</span>{title.year > 0 && <span>{title.year}</span>}<span>{title.duration}</span>
              {title.genres.slice(0, 3).map((genre) => <span key={genre}>{genre}</span>)}
            </div>
          </div>
        </div>
        <div className="detail-body">
          <div className="detail-main">
            <p className="mono detail-index-line"><span>CY / {title.type === 'series' ? 'SERIES' : 'FILM'}</span><span>{title.hasLocalPlayback ? progressLabel : 'Ready to transmit'}</span></p>
            <p className="detail-description">{title.description}</p>
            {progress > 0 && <div className="detail-progress" aria-label={progressLabel}><span style={{ width: `${progress}%` }} /></div>}
            <div className="detail-actions">
              <button type="button" onClick={onPlay} data-testid="button-detail-play" className="focus-ring detail-play"><Play size={14} fill="currentColor" /> {progress > 0 ? 'Resume' : 'Play now'}</button>
              <button type="button" onClick={onToggleSaved} data-testid="button-detail-save" className="focus-ring detail-save">{isSaved ? <Check size={14} /> : <Plus size={14} />} {isSaved ? 'In My List' : 'My List'}</button>
            </div>
          </div>
          <aside className="detail-aside">
            <div className="detail-poster"><ImageCover title={title} /><span className="mono">{title.type === 'series' ? 'SERIES' : 'FILM'}</span></div>
            <div className="detail-facts">
              <div><span>Format</span><strong>{title.type === 'series' ? 'Multi-season series' : 'Feature film'}</strong></div>
              <div><span>Genres</span><strong>{title.genres.join(' · ') || 'Unclassified'}</strong></div>
              <div><span>Access</span><strong>Local catalogue</strong></div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
function BrowseSurface() {
  const [activeSection, setActiveSection] = useState<NavKey>('home');
  const [query, setQuery] = useState('');
  const [catalogTitles, setCatalogTitles] = useState<Title[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(savedListKey) || '[]');
      return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [selectedTitle, setSelectedTitle] = useState<Title | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<'preferences' | 'help' | null>(null);
  const [reducedMotion, setReducedMotion] = useState(() => {
    try { return window.localStorage.getItem('cypher-reduced-motion') === 'true'; }
    catch { return false; }
  });
  const [, setLocation] = useLocation();
  const saved = useMemo(() => new Set(savedIds), [savedIds]);

  useEffect(() => {
    let cancelled = false;
    fetchPlayableCatalog()
      .then((availableItems) => {
        if (!cancelled) {
          setCatalogTitles(availableItems.map(catalogToTitle));
          const availableIds = new Set(availableItems.map((item) => item.id));
          setSavedIds((current) => current.filter((id) => availableIds.has(id)));
        }
      })
      .catch(() => {
        if (!cancelled) setCatalogError(true);
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(savedListKey, JSON.stringify(savedIds));
  }, [savedIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem('cypher-reduced-motion', String(reducedMotion));
      document.documentElement.dataset.cypherMotion = reducedMotion ? 'reduced' : 'standard';
    } catch {
      document.documentElement.dataset.cypherMotion = reducedMotion ? 'reduced' : 'standard';
    }
  }, [reducedMotion]);

  // Playback progress lives in localStorage, so keep the browse catalogue in sync
  // when returning from the player, switching tabs, or another same-origin tab.
  useEffect(() => {
    const refreshProgress = () => {
      setCatalogTitles((current) => current.map((title) => ({
        ...title,
        progress: readLocalProgress(title.id),
        hasLocalPlayback: hasLocalPlayback(title.id),
      })));
    };
    const refreshAvailableMedia = async () => {
      try {
        const availableItems = await fetchPlayableCatalog();
        setCatalogTitles(availableItems.map(catalogToTitle));
        const availableIds = new Set(availableItems.map((item) => item.id));
        setSavedIds((current) => current.filter((id) => availableIds.has(id)));
        setCatalogError(false);
      } catch {
        setCatalogTitles([]);
        setCatalogError(true);
      }
    };
    const refreshOnReturn = () => {
      refreshProgress();
      void refreshAvailableMedia();
    };
    window.addEventListener('storage', refreshProgress);
    window.addEventListener('focus', refreshOnReturn);

    return () => {
      window.removeEventListener('storage', refreshProgress);
      window.removeEventListener('focus', refreshOnReturn);
    };
  }, []);

  const filteredTitles = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return catalogTitles.filter((title) => {
      const matchesSection = activeSection === 'home' || (activeSection === 'series' && title.type === 'series') || (activeSection === 'films' && title.type === 'film') || (activeSection === 'my-list' && saved.has(title.id));
      if (!normalizedQuery) return matchesSection;
      const haystack = [title.name, title.eyebrow, title.description, ...title.genres].join(' ').toLowerCase();
      return matchesSection && haystack.includes(normalizedQuery);
    });
  }, [activeSection, query, saved, catalogTitles]);

  const toggleSaved = (id: string) => setSavedIds((current) => current.includes(id) ? current.filter((savedId) => savedId !== id) : [...current, id]);
  const openWatch = (title: Title) => setLocation(`/watch/${title.id}`);
  const openTitle = (title: Title) => setLocation(`/title/${title.slug || title.id}`);
  const selectNav = (key: NavKey) => {
    setActiveSection(key);
    setQuery('');
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const searchActive = query.trim().length > 0;
  const featuredTitle = catalogTitles.find((title) => title.featured) || null;
  const showHomeHero = activeSection === 'home' && !searchActive && !!featuredTitle;
  const continueTitles = catalogTitles.filter((title) => (title.progress ?? 0) > 0 && (title.progress ?? 0) < 100);
  const genreOptions = useMemo(() => {
    const counts = new Map<string, number>();
    catalogTitles.forEach((title) => title.genres.forEach((genre) => counts.set(genre, (counts.get(genre) ?? 0) + 1)));
    return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  }, [catalogTitles]);

  if (catalogLoading) {
    return (
      <div className="cypher-app grain flex min-h-[100dvh] items-center justify-center">
        <p className="mono text-[10px] uppercase tracking-[.28em] text-[#e8bc71]">Tuning the local index…</p>
      </div>
    );
  }

  if (catalogError) {
    return (
      <div className="cypher-app grain flex min-h-[100dvh] items-center justify-center px-5 text-center">
        <div>
          <p className="mono mb-3 text-[10px] uppercase tracking-[.28em] text-[#e8bc71]">Signal interrupted</p>
          <h1 className="display text-3xl font-bold text-[#eeebda]">The local catalogue is unavailable.</h1>
          <p className="mt-3 text-sm text-[#9695a2]">Check the Cypher-Stream server and refresh this page.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="cypher-app grain flex min-h-[100dvh]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[228px] flex-col border-r border-white/[.08] bg-[#101119]/90 px-5 py-7 backdrop-blur-xl lg:flex">
        <BrandMark />
        <div className="mt-16">
          <p className="mono mb-4 px-3 text-[9px] uppercase tracking-[.25em] text-[#676773]">Navigate</p>
          <nav className="space-y-1">
            {navItems.map((item) => <NavButton key={item.key} item={item} active={activeSection === item.key} onSelect={() => selectNav(item.key)} count={savedIds.length} />)}
          </nav>
        </div>
        <div className="mt-auto">
          <div className="mb-6 border-t border-white/[.08] pt-5">
             <Link href="/admin" data-testid="link-open-admin" className="focus-ring mb-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[12px] text-[#e8bc71] hover:bg-[#e8bc71]/[.06]"><Clapperboard size={16} /> Operations <ArrowUpRight size={13} className="ml-auto" /></Link>
            <button type="button" onClick={() => setActivePanel('preferences')} data-testid="button-settings" className="focus-ring flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[12px] text-[#92929d] hover:bg-white/[.04] hover:text-[#eeebda]"><SlidersHorizontal size={16} /> Preferences</button>
            <button type="button" onClick={() => setActivePanel('help')} data-testid="button-help" className="focus-ring mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[12px] text-[#92929d] hover:bg-white/[.04] hover:text-[#eeebda]"><CircleHelp size={16} /> Help Centre</button>
          </div>
          <p className="mono px-3 text-[8px] uppercase tracking-[.17em] text-[#585864]">A private cinema for<br />public curiosities.</p>
        </div>
      </aside>

      <div className="w-full lg:pl-[228px]">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-white/[.07] bg-[#0b0c14]/75 px-5 backdrop-blur-xl sm:px-8 lg:px-12">
          <div className="lg:hidden"><BrandMark /></div>
          <div className="hidden items-center gap-2 lg:flex">
            <span className="mono text-[9px] uppercase tracking-[.25em] text-[#666672]">The midnight index</span>
            <span className="h-1 w-1 rounded-full bg-[#c4e56b]" />
            <span className="mono text-[9px] tracking-[.16em] text-[#666672]">{new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit' }).toUpperCase()}</span>
          </div>
          <div className="flex items-center gap-3 sm:gap-5">
            <label className={`flex items-center gap-2 rounded-full border transition-all duration-300 ${searchActive ? 'w-56 border-[#e8bc71]/50 bg-white/[.05]' : 'w-9 border-transparent'} sm:w-64 sm:border-white/10 sm:bg-white/[.03]`} data-testid="label-search">
              <Search size={16} className="ml-2.5 shrink-0 text-[#92929d]" />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} onFocus={() => setMobileNavOpen(false)} placeholder="Search the index" aria-label="Search titles" data-testid="input-search" className="w-full bg-transparent py-2 pr-4 text-[11px] text-[#eeebda] outline-none placeholder:text-[#696975]" />
            </label>
            <button type="button" aria-label="Open navigation" onClick={() => setMobileNavOpen((open) => !open)} data-testid="button-mobile-menu" className="focus-ring text-[#eeebda] lg:hidden"><Menu size={20} /></button>
          </div>
        </header>

        {mobileNavOpen && (
          <div className="fixed inset-x-0 top-[72px] z-30 border-b border-white/10 bg-[#11121a] px-5 py-4 shadow-2xl lg:hidden">
            <nav className="grid grid-cols-4 gap-1">
              {navItems.map((item) => <NavButton key={item.key} item={item} active={activeSection === item.key} onSelect={() => selectNav(item.key)} count={savedIds.length} mobile />)}
            </nav>
             <Link href="/admin" onClick={() => setMobileNavOpen(false)} data-testid="link-mobile-admin" className="mt-3 flex items-center justify-center gap-2 border-t border-white/10 pt-3 text-[10px] font-semibold uppercase tracking-[.14em] text-[#e8bc71]"><Clapperboard size={14} /> Open operations <ArrowUpRight size={13} /></Link>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
              <button type="button" onClick={() => { setActivePanel('preferences'); setMobileNavOpen(false); }} className="flex items-center justify-center gap-2 rounded-lg border border-white/10 px-2 py-2 text-[10px] text-[#aaa9b0]"><SlidersHorizontal size={13} /> Preferences</button>
              <button type="button" onClick={() => { setActivePanel('help'); setMobileNavOpen(false); }} className="flex items-center justify-center gap-2 rounded-lg border border-white/10 px-2 py-2 text-[10px] text-[#aaa9b0]"><CircleHelp size={13} /> Help Centre</button>
            </div>
          </div>
        )}

        <main className="mx-auto max-w-[1440px] px-5 pb-24 sm:px-8 lg:px-12">
          {activeSection === 'home' && !searchActive && (
            <section className="reveal -mx-5 mb-8 overflow-hidden border-b border-white/[.08] bg-[#070610] sm:-mx-8 lg:-mx-12" data-testid="section-cypher-stream-brand">
              <img src="/brand/cypher-stream-brand.svg" alt="Cypher Stream — Stream, Enjoy, Anytime" fetchPriority="high" className="mx-auto block h-auto max-h-[420px] w-full object-contain" />
            </section>
          )}
          {activeSection === 'home' && catalogTitles.length === 0 && (
            <section className="reveal flex min-h-[42vh] flex-col items-center justify-center px-5 py-14 text-center" data-testid="empty-playable-library">
              <div className="mb-6 grid h-20 w-20 place-items-center rounded-full border border-[#e8bc71]/25 bg-[#e8bc71]/[.04] text-[#e8bc71]">
                <Clapperboard size={27} strokeWidth={1.3} />
              </div>
              <p className="mono mb-3 text-[9px] uppercase tracking-[.25em] text-[#e8bc71]">The local index is clear</p>
              <h1 className="display max-w-xl text-3xl font-bold tracking-[-.045em] text-[#eeebda] sm:text-4xl">No playable media is available yet.</h1>
              <p className="mt-4 max-w-lg text-sm leading-6 text-[#9695a2]">Only published films and series backed by media files currently present on this server appear here. Once the automatic scanner indexes usable files, they will appear in the catalogue.</p>
              <Link href="/admin" data-testid="link-empty-library-operations" className="mt-7 inline-flex items-center gap-2 rounded-lg border border-[#e8bc71]/35 px-4 py-2.5 text-xs font-semibold text-[#e8bc71] no-underline transition hover:bg-[#e8bc71]/[.08]">Review Operations <ArrowUpRight size={13} /></Link>
            </section>
          )}
          {showHomeHero && (
            <section className="reveal relative -mx-5 overflow-hidden sm:-mx-8 lg:-mx-12" data-testid="section-featured-title">
              <div className="absolute inset-0 bg-cover bg-[center_26%] sm:bg-[center_22%]" style={featuredTitle.backdrop ? { backgroundImage: `url(${featuredTitle.backdrop})` } : undefined} />
              <div className="hero-breathe absolute inset-[-3%] bg-cover bg-[center_26%] opacity-40 mix-blend-screen sm:bg-[center_22%]" style={featuredTitle.backdrop ? { backgroundImage: `url(${featuredTitle.backdrop})` } : undefined} />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0b0c14] via-[#0b0c14]/75 to-[#0b0c14]/10" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0b0c14] via-transparent to-[#0b0c14]/10" />
              <div className="relative flex min-h-[580px] items-end px-5 pb-14 pt-28 sm:min-h-[610px] sm:px-8 sm:pb-16 lg:min-h-[670px] lg:px-12 lg:pb-20">
                <div className="max-w-xl">
                  <div className="reveal-delay-1 reveal mb-6 flex items-center gap-3">
                    <span className="mono rounded-sm bg-[#c4e56b] px-2 py-1 text-[9px] font-medium uppercase tracking-[.15em] text-[#15161d]">Featured transmission</span>
                  </div>
                  <p className="reveal reveal-delay-1 mono mb-3 text-[10px] uppercase tracking-[.3em] text-[#e8bc71]">{featuredTitle.eyebrow}</p>
                  <h1 className="reveal reveal-delay-2 display max-w-lg text-[clamp(3.5rem,9vw,7.8rem)] font-bold leading-[.83] tracking-[-.08em] text-[#eeebda]">{featuredTitle.name}</h1>
                  <div className="reveal reveal-delay-2 mt-6 flex flex-wrap items-center gap-3 text-[11px] text-[#c0bec4]"><span className="text-[#c4e56b]">{featuredTitle.rating}</span>{featuredTitle.year > 0 && <><span className="text-white/20">/</span><span>{featuredTitle.year}</span></>}{featuredTitle.year > 0 && <span className="text-white/20">/</span>}<span>{featuredTitle.duration}</span>{featuredTitle.genres.map((genre) => <span key={genre}>{genre}</span>)}</div>
                  <p className="reveal reveal-delay-3 mt-5 max-w-md text-[13px] leading-6 text-[#b9b7be] sm:text-sm">{featuredTitle.description}</p>
                  <div className="reveal reveal-delay-3 mt-7 flex flex-wrap gap-3">
                    <button type="button" onClick={() => openWatch(featuredTitle)} data-testid="button-featured-play" className="focus-ring flex items-center gap-2 rounded-full bg-[#eeebda] px-6 py-3 text-[11px] font-bold text-[#14151d] transition-transform hover:scale-[1.03]"><Play size={14} fill="currentColor" /> Play now</button>
                    <button type="button" onClick={() => openTitle(featuredTitle)} data-testid="button-featured-details" className="focus-ring flex items-center gap-2 rounded-full border border-white/20 bg-[#0b0c14]/35 px-6 py-3 text-[11px] font-semibold text-[#eeebda] backdrop-blur-sm hover:border-[#e8bc71] hover:text-[#e8bc71]"><Info size={14} /> Details</button>
                  </div>
                </div>
                <div className="absolute bottom-10 right-7 hidden items-center gap-4 lg:flex">
                  <span className="mono text-[9px] uppercase tracking-[.2em] text-white/40">Scroll to explore</span>
                  <div className="h-10 w-px bg-gradient-to-b from-transparent via-[#e8bc71] to-transparent" />
                </div>
              </div>
            </section>
          )}

          {searchActive ? (
            <section className="pt-10" data-testid="section-search-results">
              <div className="mb-8 flex items-end justify-between"><div><p className="mono mb-2 text-[9px] uppercase tracking-[.25em] text-[#e8bc71]">Search results</p><h1 className="display text-3xl font-bold tracking-[-.05em] text-[#eeebda]">For “{query}”</h1></div><span className="mono text-[10px] text-[#72717d]">{filteredTitles.length} matches</span></div>
              {filteredTitles.length ? <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-6">{filteredTitles.map((title) => <PosterCard key={title.id} title={title} isSaved={saved.has(title.id)} onOpen={() => openTitle(title)} onPlay={() => openWatch(title)} onToggleSaved={() => toggleSaved(title.id)} />)}</div> : <SearchEmpty query={query} onReset={() => setQuery('')} onBrowse={() => selectNav('home')} />}
            </section>
          ) : activeSection === 'my-list' ? (
            <section className="pt-10" data-testid="section-my-list">
              <div className="mb-2"><p className="mono mb-2 text-[9px] uppercase tracking-[.25em] text-[#c4e56b]">Saved for later</p><h1 className="display text-4xl font-bold tracking-[-.06em] text-[#eeebda]">My List</h1></div>
              <p className="mb-8 text-sm text-[#85848f]">{savedIds.length ? `${savedIds.length} title${savedIds.length === 1 ? '' : 's'} in your private index.` : 'A quiet place for your next great watch.'}</p>
              {filteredTitles.length ? <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-6">{filteredTitles.map((title) => <PosterCard key={title.id} title={title} isSaved={saved.has(title.id)} onOpen={() => setSelectedTitle(title)} onPlay={() => openWatch(title)} onToggleSaved={() => toggleSaved(title.id)} />)}</div> : <MyListEmpty onBrowse={() => selectNav('home')} />}
            </section>
          ) : (
            <>
              {!showHomeHero && <div className="reveal flex items-end justify-between pt-11"><div><p className="mono mb-2 text-[9px] uppercase tracking-[.25em] text-[#e8bc71]">The index</p><h1 className="display text-4xl font-bold tracking-[-.06em] text-[#eeebda]">{activeSection === 'series' ? 'Series, in full signal.' : 'Films worth staying up for.'}</h1></div><span className="mono hidden text-[10px] text-[#72717d] sm:block">{filteredTitles.length} transmissions</span></div>}
              {showHomeHero && <TitleRow label="Pick up where you left off" kicker="Continue watching" items={continueTitles} saved={saved} onOpen={openTitle} onPlay={openWatch} onToggleSaved={toggleSaved} />}
              {(activeSection === 'series' || activeSection === 'films') && (
                <section className="reveal mt-10" data-testid={activeSection === 'series' ? 'section-series-catalog' : 'section-films-catalog'}>
                  <div className="mb-5 flex items-end justify-between">
                    <div>
                      <p className="mono mb-2 text-[9px] uppercase tracking-[.24em] text-[#c4e56b]">
                        {activeSection === 'series' ? 'Series catalogue' : 'Film catalogue'}
                      </p>
                      <h2 className="display text-[21px] font-bold tracking-[-.03em] text-[#eeebda] sm:text-[24px]">
                        {activeSection === 'series' ? 'Available transmissions' : 'Films worth staying for'}
                      </h2>
                    </div>
                    <span className="mono text-[10px] text-[#72717d]">{filteredTitles.length} titles</span>
                  </div>
                  {filteredTitles.length ? (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-6">
                      {filteredTitles.map((title) => (
                        <PosterCard key={title.id} title={title} isSaved={saved.has(title.id)} onOpen={() => setSelectedTitle(title)} onPlay={() => openWatch(title)} onToggleSaved={() => toggleSaved(title.id)} />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-white/[.08] bg-white/[.02] px-5 py-12 text-center">
                      <p className="mono text-[9px] uppercase tracking-[.2em] text-[#676773]">No matching transmissions</p>
                      <p className="mt-2 text-sm text-[#85848f]">Try another search or return to Home.</p>
                    </div>
                  )}
                </section>
              )}
              {activeSection === 'home' && (
                <>
                  {catalogTitles.filter((title) => title.type === 'series').length > 0 && (
                    <TitleRow
                      label="Tonight’s signal"
                      kicker="Series in the local index"
                      items={catalogTitles.filter((title) => title.type === 'series')}
                      saved={saved}
                      onOpen={setSelectedTitle}
                      onPlay={openWatch}
                      onToggleSaved={toggleSaved}
                    />
                  )}
                  <GenreGrid genres={genreOptions} onGenre={(genre) => setQuery(genre)} />
                  {catalogTitles.filter((title) => title.type === 'film').length > 0 && (
                    <TitleRow
                      label="Further transmissions"
                      kicker="Feature films from the archive"
                      items={catalogTitles.filter((title) => title.type === 'film')}
                      saved={saved}
                      onOpen={setSelectedTitle}
                      onPlay={openWatch}
                      onToggleSaved={toggleSaved}
                    />
                  )}
                </>
              )}
              {showHomeHero && <div className="reveal mt-16 border-y border-white/[.08] py-8" data-testid="section-membership-note"><p className="mono mb-2 text-[9px] uppercase tracking-[.25em] text-[#e8bc71]">The Cypher promise</p><p className="display text-xl font-bold tracking-[-.03em] text-[#eeebda]">Less noise. More afterglow.</p><p className="mt-3 max-w-xl text-xs leading-5 text-[#85848f]">A local cinema catalogue built from media files currently available on this server.</p></div>}
            </>
          )}
        </main>

        <footer className="border-t border-white/[.07] px-5 py-8 sm:px-8 lg:px-12">
          <div className="mx-auto flex max-w-[1440px] flex-col justify-between gap-5 text-[10px] text-[#676773] sm:flex-row sm:items-center">
            <p className="mono tracking-[.13em]">CYPHER STREAM © {new Date().getFullYear()} / MADE FOR CURIOUS VIEWERS</p>
            <p className="mono text-[#777783]">LOCAL MEDIA LIBRARY</p>
          </div>
        </footer>
      </div>

      <nav className="fixed inset-x-3 bottom-3 z-30 flex items-center justify-around rounded-2xl border border-white/10 bg-[#151620]/90 py-2 backdrop-blur-xl lg:hidden" data-testid="nav-mobile-bottom">
        {navItems.map((item) => <NavButton key={item.key} item={item} active={activeSection === item.key} onSelect={() => selectNav(item.key)} count={savedIds.length} mobile />)}
      </nav>
      {selectedTitle && <DetailPanel title={selectedTitle} isSaved={saved.has(selectedTitle.id)} onClose={() => setSelectedTitle(null)} onPlay={() => openWatch(selectedTitle)} onToggleSaved={() => toggleSaved(selectedTitle.id)} />}
      {activePanel === 'preferences' && <PreferencesPanel reducedMotion={reducedMotion} onReducedMotionChange={setReducedMotion} savedCount={savedIds.filter((id) => catalogTitles.some((title) => title.id === id)).length} onClearSaved={() => { if (window.confirm('Clear every title from My List on this device?')) setSavedIds([]); }} onClose={() => setActivePanel(null)} />}
      {activePanel === 'help' && <HelpCentrePanel onClose={() => setActivePanel(null)} />}
    </div>
  );
}


type DetailEpisode = { id: string; name: string; episodeNumber: number; sourceUrl: string | null };
type DetailSeason = { id: string; seasonNumber: number; episodes: DetailEpisode[] };

function TitleDetailPage() {
  const [, params] = useRoute('/title/:slug');
  const [, setLocation] = useLocation();
  const [title, setTitle] = useState<Title | null>(null);
  const [seasons, setSeasons] = useState<DetailSeason[]>([]);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const slug = params?.slug || '';

  useEffect(() => {
    document.documentElement.scrollTo({ top: 0, behavior: 'auto' });
    return () => {
      document.title = 'Cypher Stream';
    };
  }, [slug]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetchPlayableCatalog()
      .then(async (items) => {
        const item = items.find((candidate) => candidate.status === 'published' && (candidate.slug === slug || candidate.id === slug));
        if (!item) throw new Error('not-found');
        const mapped = catalogToTitle(item);
        const detailResponse = await fetch(`/api/titles/${mapped.id}`);
        if (!detailResponse.ok) throw new Error('media-not-available');
        const detail = await detailResponse.json() as { seasons?: DetailSeason[]; sourceUrl?: string | null };
        mapped.playbackSource = detail.sourceUrl ?? undefined;
        const detailSeasons = mapped.type === 'series' ? detail.seasons ?? [] : [];
        if (!cancelled) {
          setTitle(mapped);
          setSeasons(detailSeasons);
          try {
            const ids = JSON.parse(window.localStorage.getItem(savedListKey) || '[]') as unknown;
            setSaved(Array.isArray(ids) && ids.includes(mapped.id));
          } catch { setSaved(false); }
        }
      })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [slug]);

  const toggleSaved = () => {
    if (!title) return;
    setSaved((current) => {
      const next = !current;
      try {
        const ids = JSON.parse(window.localStorage.getItem(savedListKey) || '[]') as unknown;
        const list = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
        const updated = next ? Array.from(new Set([...list, title.id])) : list.filter((id) => id !== title.id);
        window.localStorage.setItem(savedListKey, JSON.stringify(updated));
      } catch {}
      return next;
    });
  };

  const progress = title?.progress ?? 0;
  const canonical = title ? `/title/${title.slug || title.id}` : '';

  useEffect(() => {
    if (!title) return;
    document.title = `${title.name} — Cypher Stream`;
    const description = title.description;
    let meta = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    if (!meta) { meta = document.createElement('meta'); meta.name = 'description'; document.head.appendChild(meta); }
    meta.content = description;

    const upsert = (property: string, content: string) => {
      let node = document.querySelector(`meta[property="${property}"]`) as HTMLMetaElement | null;
      if (!node) { node = document.createElement('meta'); node.setAttribute('property', property); document.head.appendChild(node); }
      node.content = content;
    };
    upsert('og:title', title.name);
    upsert('og:description', description);
    upsert('og:type', title.type === 'series' ? 'video.tv_show' : 'video.movie');
    if (title.poster) upsert('og:image', title.poster);

    let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
    link.href = window.location.origin + canonical;

    document.head.querySelectorAll('script[data-cypher-title="true"]').forEach((node) => node.remove());
    const jsonLd = document.createElement('script');
    jsonLd.type = 'application/ld+json';
    jsonLd.dataset.cypherTitle = 'true';
    jsonLd.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': title.type === 'series' ? 'TVSeries' : 'Movie',
      name: title.name,
      description,
      image: title.poster ? [title.poster] : undefined,
      dateCreated: title.year > 0 ? String(title.year) : undefined,
      genre: title.genres,
      url: window.location.origin + canonical,
    });
    document.head.appendChild(jsonLd);
    return () => {
      document.head.querySelectorAll('script[data-cypher-title="true"]').forEach((node) => node.remove());
    };
  }, [title, canonical]);

  if (loading) return <div className="cypher-app grain flex min-h-[100dvh] items-center justify-center"><p className="mono text-[10px] uppercase tracking-[.28em] text-[#e8bc71]">Opening transmission…</p></div>;
  if (error || !title) return <div className="cypher-app grain flex min-h-[100dvh] flex-col items-center justify-center px-5 text-center"><p className="mono mb-3 text-[10px] uppercase tracking-[.28em] text-[#e8bc71]">Signal not found</p><h1 className="display text-4xl font-bold text-[#eeebda]">That title is not in the local index.</h1><button type="button" onClick={() => setLocation('/')} className="focus-ring mt-7 rounded-full bg-[#eeebda] px-5 py-2.5 text-[11px] font-bold text-[#14151d]">Return home</button></div>;

  const play = () => setLocation(`/watch/${title.id}`);

  return (
    <div className="cypher-app grain min-h-[100dvh]">
      <header className="title-page-header">
        <button type="button" onClick={() => window.history.length > 1 ? window.history.back() : setLocation('/')} className="focus-ring title-page-back"><ChevronLeft size={16} /> Back</button>
        <BrandMark />
        <Link href="/" className="mono title-page-home">Browse index <ArrowUpRight size={12} /></Link>
      </header>
      <main className="title-page">
        <section className="title-page-hero">
          <div className="title-page-art" style={title.backdrop ? { backgroundImage: `url(${title.backdrop})` } : undefined} />
          <div className="title-page-overlay" />
          <div className="title-page-copy">
            <p className="mono detail-kicker">{title.type === 'series' ? 'Series transmission' : 'Feature transmission'}</p>
            <h1 className="display title-page-name">{title.name}</h1>
            <div className="detail-meta"><span className="detail-signal">{title.rating}</span>{title.year > 0 && <span>{title.year}</span>}<span>{title.duration}</span>{title.genres.slice(0, 4).map((genre) => <span key={genre}>{genre}</span>)}</div>
            <p className="title-page-description">{title.description}</p>
            <div className="detail-actions">
              <button type="button" onClick={play} className="focus-ring detail-play"><Play size={14} fill="currentColor" /> {progress > 0 ? 'Resume' : 'Play now'}</button>
              <button type="button" onClick={toggleSaved} className="focus-ring detail-save">{saved ? <Check size={14} /> : <Plus size={14} />} {saved ? 'In My List' : 'My List'}</button>
            </div>
          </div>
        </section>
        <section className="title-page-content">
          <div className="title-page-poster"><ImageCover title={title} /></div>
          <div className="title-page-info">
            <p className="mono title-page-label">Local catalogue / {title.type === 'series' ? 'Series' : 'Film'}</p>
            <h2 className="display">About this transmission</h2>
            <p>{title.description}</p>
            {progress > 0 && <div className="detail-progress"><span style={{ width: `${progress}%` }} /></div>}
            <div className="title-page-facts"><span>{title.genres.join(' · ')}</span><span>{title.type === 'series' ? 'Multiple seasons' : 'Feature film'}</span><span>Available locally</span></div>
          </div>
        </section>
        {title.type === 'series' && seasons.length > 0 && (
          <section className="title-page-seasons">
            <div className="title-page-section-heading"><div><p className="mono title-page-label">Episode index</p><h2 className="display">Seasons & episodes</h2></div><span className="mono">{seasons.length} seasons</span></div>
            <div className="title-page-season-grid">
              {seasons.map((season) => (
                <div key={season.id} className="title-page-season">
                  <div className="title-page-season-heading"><span>Season {String(season.seasonNumber).padStart(2, '0')}</span><small>{season.episodes.length} episodes</small></div>
                  <div className="title-page-episodes">
                    {season.episodes.map((episode) => (
                      <button key={episode.id} type="button" onClick={() => setLocation(`/watch/${title.id}?episode=${episode.id}`)} className="focus-ring title-page-episode" disabled={!episode.sourceUrl}>
                        <span>E{String(episode.episodeNumber).padStart(2, '0')}</span><strong>{episode.name}</strong><ArrowUpRight size={12} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function Router() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/admin" component={AdminStudio} />
        <Route path="/title/:slug" component={TitleDetailPage} />
        <Route path="/watch/:id" component={WatchPage} />
        <Route path="/" component={BrowseSurface} />
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  useEffect(() => {
    try {
      document.documentElement.dataset.cypherMotion =
        window.localStorage.getItem('cypher-reduced-motion') === 'true' ? 'reduced' : 'standard';
    } catch {
      document.documentElement.dataset.cypherMotion = 'standard';
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;