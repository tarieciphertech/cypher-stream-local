import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  CheckCircle2,
  Clapperboard,
  Database,
  Film,
  FolderOpen,
  HardDrive,
  Layers3,
  RefreshCw,
  Server,
  ShieldAlert,
  Tv,
  Video,
} from 'lucide-react';
import { Link } from 'wouter';

type Overview = {
  availableMedia: { titles: number; films: number; series: number };
  mediaDirectory: string;
  checkedAt: string;
  titles: {
    total: number;
    published: number;
    drafts: number;
    archived: number;
    films: number;
    series: number;
  };
  media: {
    assets: number;
    sources: number;
    assetsWithoutSource: number;
  };
};

type ScannerStatus = {
  available: boolean;
  error?: string;
  detail?: string;
  timer?: { active: boolean; state: string; nextRun: string | null };
  lastRun?: {
    startedAt: string | null;
    finishedAt: string | null;
    result: string;
    exitCode: number | null;
    successful: boolean;
    summary: string | null;
    counts: Record<string, number> | null;
  };
  recentFailures?: string[];
};

type CatalogItem = {
  id: string;
  slug: string;
  name: string;
  mediaType: 'film' | 'series';
  releaseYear: number | null;
  posterUrl: string | null;
  synopsis: string | null;
  sourceUrl: string | null;
  hasPlaybackSource?: boolean;
  status: 'draft' | 'published' | 'archived';
};

const numberFormat = new Intl.NumberFormat();
const shellQuote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  accent = 'text-[#d8b77b]',
}: {
  label: string;
  value: number | null;
  detail: string;
  icon: typeof Film;
  accent?: string;
}) {
  return (
    <article className="rounded-xl border border-white/[.08] bg-[#141821]/90 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="mono text-[10px] uppercase tracking-[.2em] text-[#858b99]">{label}</p>
          <p className={`mt-4 display text-4xl font-semibold tracking-tight text-[#f0eee7] ${accent}`} data-testid={`metric-${label.toLowerCase().replaceAll(' ', '-')}`}>
            {value === null ? '—' : numberFormat.format(value)}
          </p>
          <p className="mt-2 text-xs text-[#858b99]">{detail}</p>
        </div>
        <span className="grid h-10 w-10 place-items-center rounded-lg border border-white/[.08] bg-white/[.03] text-[#c9b17f]">
          <Icon size={18} strokeWidth={1.6} />
        </span>
      </div>
    </article>
  );
}

function StatusLine({ label, detail, online }: { label: string; detail: string; online: boolean | null }) {
  const tone = online === true
    ? 'border-emerald-400/20 bg-emerald-400/[.07] text-emerald-300'
    : online === false
      ? 'border-rose-400/20 bg-rose-400/[.07] text-rose-300'
      : 'border-white/10 bg-white/[.04] text-[#9ca3af]';
  const dot = online === true ? 'bg-emerald-400' : online === false ? 'bg-rose-400' : 'bg-[#9ca3af]';
  return (
    <div className="flex items-center justify-between gap-4 border-b border-white/[.07] py-4 last:border-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[#e9e7df]">{label}</p>
        <p className="mt-1 text-xs text-[#858b99]">{detail}</p>
      </div>
      <span className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-wider ${tone}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
        {online === null ? 'Checking' : online ? 'Operational' : 'Unavailable'}
      </span>
    </div>
  );
}

export default function AdminStudio() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [recentTitles, setRecentTitles] = useState<CatalogItem[]>([]);
  const [scanner, setScanner] = useState<ScannerStatus | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [databaseOnline, setDatabaseOnline] = useState<boolean | null>(null);
  const [catalogOnline, setCatalogOnline] = useState<boolean | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [sourceDirectory, setSourceDirectory] = useState('');
  const [sshDestination, setSshDestination] = useState('');
  const [copyFeedback, setCopyFeedback] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    const [healthResult, overviewResult, catalogResult, scannerResult] = await Promise.allSettled([
      fetch('/api/healthz').then(async (response) => {
        if (!response.ok) throw new Error('API health check failed');
        return response.json() as Promise<{ status: string }>;
      }),
      fetch('/api/admin/overview').then(async (response) => {
        if (!response.ok) throw new Error('Database overview request failed');
        return response.json() as Promise<Overview>;
      }),
      fetch('/api/catalog?limit=8&offset=0').then(async (response) => {
        if (!response.ok) throw new Error('Catalogue request failed');
        return response.json() as Promise<{ items: CatalogItem[] }>;
      }),
      fetch('/api/admin/scanner-status').then(async (response) => {
        if (!response.ok) throw new Error('Scanner status request failed');
        return response.json() as Promise<ScannerStatus>;
      }),
    ]);

    const healthy = healthResult.status === 'fulfilled' && healthResult.value.status === 'ok';
    setApiOnline(healthy);
    setCatalogOnline(catalogResult.status === 'fulfilled');
    setCatalogError(catalogResult.status === 'rejected');
    if (overviewResult.status === 'fulfilled') setLastUpdated(overviewResult.value.checkedAt || new Date().toISOString());
    else if (healthResult.status === 'fulfilled' || catalogResult.status === 'fulfilled') setLastUpdated(new Date().toISOString());
    if (overviewResult.status === 'fulfilled') {
      setOverview(overviewResult.value);
      setDatabaseOnline(true);
    } else {
      setOverview(null);
      setDatabaseOnline(false);
    }
    if (catalogResult.status === 'fulfilled') setRecentTitles(catalogResult.value.items);
    else setRecentTitles([]);
    setScanner(scannerResult.status === 'fulfilled' ? scannerResult.value : {
      available: false,
      error: 'Scanner status endpoint could not be reached.',
    });

    if (!healthy || overviewResult.status === 'rejected' || catalogResult.status === 'rejected') {
      setError('Some live system information could not be loaded. Check the API and database services.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const titles = overview?.titles;
  const media = overview?.media;
  const availableMedia = overview?.availableMedia;
  const mediaDirectory = overview?.mediaDirectory;
  const validSshDestination = /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(sshDestination.trim());
  const rsyncCommand = sourceDirectory.trim() && validSshDestination && mediaDirectory
    ? 'rsync -avh --progress -- ' +
      shellQuote(sourceDirectory.trim().endsWith('/') ? sourceDirectory.trim() : sourceDirectory.trim() + '/') +
      ' ' + sshDestination.trim() + ':' +
      shellQuote(mediaDirectory.endsWith('/') ? mediaDirectory : mediaDirectory + '/')
    : null;

  const copyRsyncCommand = async () => {
    if (!rsyncCommand) return;
    try {
      await navigator.clipboard.writeText(rsyncCommand);
      setCopyFeedback('Command copied.');
    } catch {
      setCopyFeedback('Clipboard access failed. Select and copy the command manually.');
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#0b0e14] text-[#eeece5]">
      <header className="sticky top-0 z-30 border-b border-white/[.07] bg-[#0b0e14]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3 text-[#eeeae0] no-underline" data-testid="link-studio-public">
            <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-[#8b4cff]/70 bg-[#090713]">
              <img src="/brand/cypher-stream-mark.svg" alt="" aria-hidden="true" className="h-full w-full object-cover" />
            </span>
            <span>
              <strong className="block display text-sm tracking-[.18em]">CYPHER STREAM</strong>
              <small className="mono mt-1 block text-[8px] tracking-[.25em] text-[#747b89]">OPERATIONS / LOCAL</small>
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-2 text-[10px] uppercase tracking-[.16em] text-[#8d95a2] sm:flex">
              <span className={`h-1.5 w-1.5 rounded-full ${apiOnline === true ? 'bg-emerald-400' : apiOnline === false ? 'bg-rose-400' : 'bg-[#9ca3af]'}`} /> {apiOnline === true ? 'API online' : apiOnline === false ? 'API unavailable' : 'Checking API'}
            </span>
            <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs text-[#dedbd2] transition hover:border-[#d8b77b]/50 disabled:opacity-50" data-testid="button-refresh-dashboard">
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
            <Link href="/" className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#d8b77b] px-3 text-xs font-semibold text-[#17150f] no-underline transition hover:bg-[#e6c991]" data-testid="link-return-public">
              <ArrowLeft size={13} /> <span className="hidden sm:inline">Cinema</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-5 pb-16 pt-9 sm:px-8 sm:pt-12">
        <section className="mb-9 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <p className="mono text-[10px] uppercase tracking-[.25em] text-[#d8b77b]">Control room / System overview</p>
            <h1 className="mt-3 display text-4xl font-semibold tracking-[-.055em] text-[#f0eee7] sm:text-5xl">Media operations<span className="text-[#d8b77b]">.</span></h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#9299a6]">Monitor the live catalogue, media index, and local streaming services. Media is ingested directly into the server; this dashboard does not upload or move files.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#9299a6]">
            <Activity size={15} className="text-[#d8b77b]" />
            {loading ? 'Refreshing live metrics…' : lastUpdated ? `Updated ${new Date(lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not yet refreshed'}
          </div>
        </section>

        {error && (
          <div role="alert" className="mb-6 flex items-start gap-3 rounded-lg border border-amber-400/20 bg-amber-400/[.06] p-4 text-sm text-amber-100">
            <ShieldAlert size={17} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Catalogue metrics">
          <MetricCard label="Playable titles" value={availableMedia?.titles ?? null} detail={`${titles?.total ?? '—'} catalogue records in the database`} icon={Layers3} />
          <MetricCard label="Playable films" value={availableMedia?.films ?? null} detail="Published films with a real local media file" icon={Film} />
          <MetricCard label="Playable series" value={availableMedia?.series ?? null} detail="Published series with at least one existing episode file" icon={Tv} accent="text-[#b9d58b]" />
          <MetricCard label="Media asset records" value={media?.assets ?? null} detail={media ? `${numberFormat.format(media.sources)} registered playback sources` : 'Awaiting database metrics'} icon={Video} accent="text-[#9bc8d7]" />
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
          <div className="rounded-xl border border-white/[.08] bg-[#11151d] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="mono text-[9px] uppercase tracking-[.22em] text-[#d8b77b]">01 / Infrastructure</p>
                <h2 className="mt-2 display text-xl font-semibold">Service status</h2>
              </div>
              <Server size={19} className="text-[#aab1bd]" />
            </div>
            <div className="mt-3">
              <StatusLine label="Cypher-Stream API" detail="Health endpoint responds to live requests" online={apiOnline} />
              <StatusLine label="PostgreSQL catalogue" detail="Database-backed metrics query" online={databaseOnline} />
              <StatusLine label="Playable media index" detail="Catalogue request filters for existing local media files" online={catalogOnline} />
              <StatusLine
                label="Automatic media scanner"
                detail={scanner?.available
                  ? `Timer ${scanner.timer?.active ? 'active' : 'inactive'} · Last result: ${scanner.lastRun?.result ?? 'unknown'}`
                  : 'Live systemd status unavailable'}
                online={scanner?.available ? Boolean(scanner.timer?.active) : null}
              />
            </div>
            <p className="mt-4 text-[10px] leading-5 text-[#737b89]">Scanner information is read live from systemd and the service journal. This dashboard does not start, stop, or trigger scans.</p>
          </div>

          <div className="rounded-xl border border-white/[.08] bg-[#11151d] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="mono text-[9px] uppercase tracking-[.22em] text-[#d8b77b]">02 / Media index</p>
                <h2 className="mt-2 display text-xl font-semibold">Asset integrity</h2>
              </div>
              <Database size={19} className="text-[#aab1bd]" />
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-white/[.07] bg-white/[.025] p-4">
                <p className="text-xs text-[#858b99]">Registered sources</p>
                <p className="mt-2 display text-3xl text-[#f0eee7]">{media ? numberFormat.format(media.sources) : '—'}</p>
              </div>
              <div className="rounded-lg border border-white/[.07] bg-white/[.025] p-4">
                <p className="text-xs text-[#858b99]">Assets without source</p>
                <p className={`mt-2 display text-3xl ${media && media.assetsWithoutSource > 0 ? 'text-amber-300' : 'text-[#f0eee7]'}`}>{media ? numberFormat.format(media.assetsWithoutSource) : '—'}</p>
              </div>
            </div>
            <div className="mt-5 flex items-start gap-3 rounded-lg border border-white/[.07] p-4">
              <CheckCircle2 size={17} className={!media ? 'mt-0.5 text-[#858b99]' : media.assetsWithoutSource === 0 ? 'mt-0.5 text-emerald-300' : 'mt-0.5 text-amber-300'} />
              <div>
                <p className="text-sm font-medium text-[#e7e5dd]">{!media ? 'Media integrity unknown' : media.assetsWithoutSource === 0 ? 'All indexed assets have a source record' : 'Some assets need attention'}</p>
                <p className="mt-1 text-xs leading-5 text-[#858b99]">These figures come from the PostgreSQL media asset and video source records.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="mt-5 rounded-xl border border-white/[.08] bg-[#11151d] p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mono text-[9px] uppercase tracking-[.22em] text-[#d8b77b]">03 / Scanner telemetry</p>
              <h2 className="mt-2 display text-xl font-semibold">Automatic scan history</h2>
              <p className="mt-2 text-xs leading-5 text-[#858b99]">Live timer schedule, most recent service execution and scanner summary from the system journal.</p>
            </div>
            <span className={`rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-wider ${scanner?.available && scanner.timer?.active ? 'border-emerald-400/20 bg-emerald-400/[.07] text-emerald-300' : 'border-amber-400/20 bg-amber-400/[.07] text-amber-200'}`}>
              {scanner?.available ? (scanner.timer?.active ? 'Timer active' : 'Timer inactive') : 'Telemetry unavailable'}
            </span>
          </div>
          {scanner?.available ? (
            <>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-white/[.07] bg-white/[.025] p-4">
                  <p className="text-xs text-[#858b99]">Last completed</p>
                  <p className="mt-2 text-sm font-medium text-[#e9e7df]">{scanner.lastRun?.finishedAt ?? 'No completed run recorded'}</p>
                </div>
                <div className="rounded-lg border border-white/[.07] bg-white/[.025] p-4">
                  <p className="text-xs text-[#858b99]">Next scheduled run</p>
                  <p className="mt-2 text-sm font-medium text-[#e9e7df]">{scanner.timer?.nextRun ?? 'Not scheduled'}</p>
                </div>
                <div className="rounded-lg border border-white/[.07] bg-white/[.025] p-4">
                  <p className="text-xs text-[#858b99]">Last execution</p>
                  <p className={`mt-2 text-sm font-medium ${scanner.lastRun?.successful ? 'text-emerald-300' : 'text-amber-200'}`}>{scanner.lastRun?.result ?? 'Unknown'}{scanner.lastRun?.exitCode !== null && scanner.lastRun?.exitCode !== undefined ? ` · exit ${scanner.lastRun.exitCode}` : ''}</p>
                </div>
                <div className="rounded-lg border border-white/[.07] bg-white/[.025] p-4">
                  <p className="text-xs text-[#858b99]">Files processed</p>
                  <p className="mt-2 display text-2xl text-[#f0eee7]">{scanner.lastRun?.counts?.processed == null ? '—' : numberFormat.format(scanner.lastRun.counts.processed)}</p>
                </div>
              </div>
              {scanner.lastRun?.counts && (
                <div className="mt-4 flex flex-wrap gap-2 text-[10px] text-[#aab1bd]">
                  {(['discovered', 'existing_titles', 'new_titles', 'recent', 'review', 'failed'] as const).map((key) => (
                    <span key={key} className="rounded-md border border-white/[.08] px-2.5 py-1.5">{key.replaceAll('_', ' ')}: {numberFormat.format(scanner.lastRun?.counts?.[key] ?? 0)}</span>
                  ))}
                </div>
              )}
              {scanner.lastRun?.summary && <p className="mt-3 break-words font-mono text-[10px] leading-5 text-[#8e98a7]">{scanner.lastRun.summary}</p>}
              {scanner.recentFailures && scanner.recentFailures.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/[.04] p-4">
                  <p className="text-xs font-medium text-amber-200">Recent scanner warnings or failures</p>
                  {scanner.recentFailures.map((line, index) => <p key={index} className="mt-2 break-words text-[10px] leading-5 text-[#c1a98a]">{line}</p>)}
                </div>
              )}
            </>
          ) : (
            <p className="mt-5 rounded-lg border border-amber-400/20 bg-amber-400/[.04] p-4 text-xs leading-5 text-amber-100">
              {scanner?.error ?? 'Live scanner telemetry is not available.'} {scanner?.detail ?? 'Check systemd and journal permissions for the API service account.'}
            </p>
          )}
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
          <div className="rounded-xl border border-white/[.08] bg-[#11151d] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="mono text-[9px] uppercase tracking-[.22em] text-[#d8b77b]">04 / Catalogue</p>
                <h2 className="mt-2 display text-xl font-semibold">Recently indexed titles</h2>
              </div>
              <FolderOpen size={19} className="text-[#aab1bd]" />
            </div>
            <div className="mt-5 divide-y divide-white/[.07]">
              {recentTitles.map((item) => (
                <article key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="h-[58px] w-11 shrink-0 overflow-hidden rounded bg-[#252b36]">
                    {item.posterUrl ? <img src={item.posterUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-[#7e8794]">{item.mediaType === 'series' ? <Tv size={16} /> : <Clapperboard size={16} />}</div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#e8e6df]">{item.name}</p>
                    <p className="mt-1 text-[10px] uppercase tracking-wider text-[#7f8794]">{item.mediaType} {item.releaseYear ? `· ${item.releaseYear}` : ''}</p>
                  </div>
                  <span className={`shrink-0 text-[10px] ${(item.hasPlaybackSource ?? Boolean(item.sourceUrl)) ? 'text-emerald-300' : 'text-amber-300'}`}>{(item.hasPlaybackSource ?? Boolean(item.sourceUrl)) ? (item.mediaType === 'series' ? 'Episode file present' : 'Media file present') : 'No media file'}</span>
                </article>
              ))}
              {!loading && recentTitles.length === 0 && <p className="py-8 text-center text-xs text-[#858b99]">{catalogError ? 'The live catalogue could not be loaded.' : 'No playable media files are currently available.'}</p>}
              {loading && <p className="py-8 text-center text-xs text-[#858b99]">Loading catalogue…</p>}
            </div>
          </div>

          <div className="rounded-xl border border-white/[.08] bg-[#11151d] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="mono text-[9px] uppercase tracking-[.22em] text-[#d8b77b]">05 / Ingestion</p>
                <h2 className="mt-2 display text-xl font-semibold">Bring media in</h2>
              </div>
              <HardDrive size={19} className="text-[#aab1bd]" />
            </div>
            <p className="mt-4 text-xs leading-5 text-[#9299a6]">Copy media directly into the server’s media directory with rsync. The scheduled scanner discovers and indexes stable files automatically.</p>
            <div className="mt-4 rounded-lg border border-white/[.08] bg-[#090c12] p-4">
              <p className="mono mb-2 text-[9px] uppercase tracking-[.16em] text-[#7d8794]">Configured server media directory</p>
              <code className="block break-all text-[11px] leading-5 text-[#d8c28f]">{mediaDirectory ?? 'Unavailable until the API responds'}</code>
            </div>
            <div className="mt-3 grid gap-3 rounded-lg border border-white/[.08] bg-[#090c12] p-4">
              <label className="grid gap-1.5 text-[10px] text-[#aab1bd]">
                Source folder on this computer
                <input value={sourceDirectory} onChange={(event) => { setSourceDirectory(event.target.value); setCopyFeedback(''); }} placeholder="/path/to/your/media/" className="min-w-0 rounded-md border border-white/10 bg-[#11151d] px-3 py-2 text-xs text-[#e8e6df] outline-none focus:border-[#d8b77b]/60" data-testid="input-rsync-source" />
              </label>
              <label className="grid gap-1.5 text-[10px] text-[#aab1bd]">
                SSH destination (user@host)
                <input value={sshDestination} onChange={(event) => { setSshDestination(event.target.value); setCopyFeedback(''); }} placeholder="cipher@server-address" className="min-w-0 rounded-md border border-white/10 bg-[#11151d] px-3 py-2 text-xs text-[#e8e6df] outline-none focus:border-[#d8b77b]/60" data-testid="input-rsync-destination" />
              </label>
              <div className="mb-1 flex items-center gap-2 text-[9px] uppercase tracking-[.16em] text-[#7d8794]">
                <ArrowDownToLine size={12} /> Generated transfer command
              </div>
              {rsyncCommand ? (
                <>
                  <code className="block break-all text-[10px] leading-5 text-[#d2d7df]">{rsyncCommand}</code>
                  <button type="button" onClick={() => void copyRsyncCommand()} className="w-fit rounded-md border border-white/10 px-3 py-2 text-[10px] text-[#d8b77b] transition hover:border-[#d8b77b]/50" data-testid="button-copy-rsync">Copy command</button>
                </>
              ) : (
                <p className="text-[10px] leading-5 text-[#7d8794]">Enter your source folder and SSH destination to generate a command for the configured server directory.</p>
              )}
              {copyFeedback && <p role="status" className="text-[10px] text-[#c4e56b]">{copyFeedback}</p>}
              {sshDestination.trim() && !validSshDestination && <p className="text-[10px] text-amber-200">Use the format user@host without spaces.</p>}
            </div>
            <div className="mt-4 flex items-start gap-2 text-[10px] leading-5 text-[#858b99]">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-300" />
              No browser upload, duplicate staging folder, or manual scan button. Keep using the terminal workflow.
            </div>
          </div>
        </section>

        <footer className="mt-8 flex flex-col gap-2 border-t border-white/[.07] pt-5 text-[10px] text-[#6f7785] sm:flex-row sm:items-center sm:justify-between">
          <span className="mono uppercase tracking-[.14em]">Cypher-Stream Local / Operations</span>
          <span>Read-only dashboard · Media stays on your server</span>
        </footer>
      </main>
    </div>
  );
}
