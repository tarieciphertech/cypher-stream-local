#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdir, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const databaseUrl = process.env.DATABASE_URL;
const tmdbApiKey = process.env.TMDB_API_KEY;
const mediaRoot = path.resolve(process.env.MEDIA_ROOT ?? path.resolve(import.meta.dirname, "..", "media"));
const artworkRoot = path.join(mediaRoot, "artwork");
const dryRun = process.argv.includes("--dry-run");

if (!databaseUrl) throw new Error("DATABASE_URL is required.");
if (!tmdbApiKey) throw new Error("TMDB_API_KEY is required to enrich catalogue records from TMDB.");

const sql = (value) => value == null ? "null" : "'" + String(value).replaceAll("'", "''") + "'";
const normalize = (value) => String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const slugify = (value) => normalize(value).slice(0, 90) || "title";

function queryJson(query) {
  return execFileSync("psql", [
    "--no-psqlrc", "--tuples-only", "--no-align",
    "--set", "ON_ERROR_STOP=1",
    "--set", "default_transaction_read_only=on",
    "--dbname", databaseUrl,
    "--command", query,
  ], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).trim();
}

function resolveMediaPath(storageKey) {
  if (!storageKey || path.isAbsolute(storageKey)) return null;
  const resolved = path.resolve(mediaRoot, storageKey);
  const relative = path.relative(mediaRoot, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return resolved;
}

async function isPresentMedia(storageKey) {
  const filePath = resolveMediaPath(storageKey);
  if (!filePath) return false;
  try {
    const [realRoot, realFile] = await Promise.all([realpath(mediaRoot), realpath(filePath)]);
    const relative = path.relative(realRoot, realFile);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return false;
    const info = await stat(realFile);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

async function tmdbJson(endpoint, params = {}) {
  const url = new URL(`https://api.themoviedb.org/3/${endpoint}`);
  url.search = new URLSearchParams({ api_key: tmdbApiKey, language: "en-US", ...params }).toString();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`TMDB request failed (${response.status}) for ${endpoint}`);
  return response.json();
}

async function findMatch(title) {
  const isFilm = title.media_type === "film";
  const endpoint = isFilm ? "search/movie" : "search/tv";
  const params = isFilm && title.release_year ? { year: String(title.release_year) } : {};
  const payload = await tmdbJson(endpoint, { query: title.name, ...params });
  const candidates = (payload.results ?? []).filter((item) => {
    const candidateName = isFilm ? item.title : item.name;
    return normalize(candidateName) === normalize(title.name);
  });
  if (!candidates.length) return null;
  const yearMatches = title.release_year
    ? candidates.filter((item) => {
        const date = isFilm ? item.release_date : item.first_air_date;
        return date?.startsWith(String(title.release_year));
      })
    : candidates;
  const selected = yearMatches.length === 1 ? yearMatches[0] : candidates.length === 1 ? candidates[0] : null;
  if (!selected) return null;
  return tmdbJson(`${isFilm ? "movie" : "tv"}/${selected.id}`);
}

async function saveArtwork(url, fileName, expectedPath) {
  if (!url) return null;
  await mkdir(artworkRoot, { recursive: true });
  const destination = path.join(artworkRoot, fileName);
  try {
    const existing = await stat(destination);
    if (existing.isFile() && existing.size > 0) return expectedPath;
  } catch {
    // The artwork has not been cached yet.
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Artwork download failed (${response.status})`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) throw new Error("Artwork provider returned a non-image response");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw new Error("Artwork provider returned an empty image");
  await writeFile(destination, bytes);
  return expectedPath;
}

const rows = JSON.parse(queryJson(
  "select coalesce(json_agg(row_to_json(x)), '[]'::json)::text from (" +
  "select distinct t.id, t.name, t.media_type, t.release_year, t.runtime_minutes, ma.storage_key " +
  "from public.titles t " +
  "join public.media_assets ma on ma.asset_type='video' and ma.storage_key is not null and (" +
  "ma.title_id=t.id or exists (select 1 from public.episodes e join public.seasons s on s.id=e.season_id " +
  "where e.id=ma.episode_id and s.title_id=t.id)) " +
  "where t.status='published' order by t.name, ma.storage_key" +
  ") x"
) || "[]");

const mediaBackedTitles = new Map();
for (const row of rows) {
  if (await isPresentMedia(row.storage_key)) mediaBackedTitles.set(row.id, row);
}

if (!mediaBackedTitles.size) {
  console.log("No published catalogue titles with present, non-empty local video files need enrichment.");
  process.exit(0);
}

const statements = ["begin;"];
let enriched = 0;
let unmatched = 0;
let skipped = 0;

for (const title of mediaBackedTitles.values()) {
  try {
    const details = await findMatch(title);
    if (!details) {
      unmatched++;
      console.log(`[unmatched] ${title.name} (${title.media_type})`);
      continue;
    }

    const isFilm = title.media_type === "film";
    const releaseDate = isFilm ? details.release_date : details.first_air_date;
    const year = releaseDate ? Number(releaseDate.slice(0, 4)) : null;
    const runtime = isFilm
      ? details.runtime
      : (details.episode_run_time ?? []).find((value) => Number.isInteger(value) && value > 0);
    const posterFile = `${slugify(title.name)}-${slugify(title.id)}-poster.jpg`;
    const backdropFile = `${slugify(title.name)}-${slugify(title.id)}-backdrop.jpg`;
    const posterUrl = details.poster_path
      ? (dryRun ? `available from TMDB` : await saveArtwork(`https://image.tmdb.org/t/p/w780${details.poster_path}`, posterFile, `/media/artwork/${posterFile}`))
      : null;
    const backdropUrl = details.backdrop_path
      ? (dryRun ? `available from TMDB` : await saveArtwork(`https://image.tmdb.org/t/p/w1280${details.backdrop_path}`, backdropFile, `/media/artwork/${backdropFile}`))
      : null;

    const synopsis = details.overview?.trim() || null;
    const genres = Array.isArray(details.genres) ? details.genres.map((genre) => genre.name).filter(Boolean) : [];
    if (dryRun) {
      console.log(`[would enrich] ${title.name} | year=${year ?? "—"} | genres=${genres.join(", ") || "—"} | poster=${posterUrl ? "yes" : "no"} | backdrop=${backdropUrl ? "yes" : "no"}`);
      enriched++;
      continue;
    }

    statements.push(
      "update public.titles set " +
      "synopsis=coalesce(nullif(synopsis,'')," + sql(synopsis) + "), " +
      "release_year=coalesce(release_year," + (year ?? "null") + "), " +
      "runtime_minutes=coalesce(runtime_minutes," + (Number.isInteger(runtime) && runtime > 0 ? runtime : "null") + "), " +
      "poster_url=coalesce(poster_url," + sql(posterUrl) + "), " +
      "backdrop_url=coalesce(backdrop_url," + sql(backdropUrl) + "), " +
      "updated_at=now() where id=" + sql(title.id) + ";"
    );

    for (const genreName of genres) {
      const genreSlug = slugify(genreName);
      statements.push(
        "insert into public.genres (slug,name) values (" + sql(genreSlug) + "," + sql(genreName) + ") " +
        "on conflict (slug) do update set name=excluded.name;"
      );
      statements.push(
        "insert into public.title_genres (title_id,genre_id) select " + sql(title.id) +
        ", id from public.genres where slug=" + sql(genreSlug) + " on conflict do nothing;"
      );
    }
    enriched++;
    console.log(`[enriched] ${title.name}`);
  } catch (error) {
    skipped++;
    console.warn(`[skipped] ${title.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (!dryRun && enriched > 0) {
  statements.push("commit;");
  execFileSync("psql", ["--no-psqlrc", "--dbname", databaseUrl, "--set", "ON_ERROR_STOP=1"], {
    input: statements.join("\n"),
    encoding: "utf8",
    stdio: ["pipe", "inherit", "inherit"],
  });
} else if (!dryRun) {
  statements.push("rollback;");
}

console.log(`Summary: media-backed titles=${mediaBackedTitles.size}, ${dryRun ? "would enrich" : "enriched"}=${enriched}, unmatched=${unmatched}, skipped=${skipped}.`);
