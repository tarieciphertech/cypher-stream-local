#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";

const mediaRoot = path.resolve(process.env.MEDIA_ROOT ?? path.resolve(import.meta.dirname, "..", "media"));
const databaseUrl = process.env.DATABASE_URL;
const dryRun = process.argv.includes("--dry-run");
const stabilitySeconds = Math.max(0, Number(process.env.MEDIA_STABILITY_SECONDS ?? 60));
const maxFiles = Math.max(1, Number(process.env.MEDIA_SCAN_LIMIT ?? 10000));
const extensions = new Set([".mp4", ".mkv", ".webm", ".mov", ".avi", ".m4v", ".ts", ".m2ts"]);
const mimeTypes = {
  ".mp4": "video/mp4", ".m4v": "video/x-m4v", ".webm": "video/webm",
  ".mov": "video/quicktime", ".mkv": "video/x-matroska", ".avi": "video/x-msvideo",
  ".ts": "video/mp2t", ".m2ts": "video/mp2t",
};

if (!databaseUrl && !dryRun) throw new Error("DATABASE_URL is required.");
if (!dryRun && !process.env.MEDIA_ROOT) console.warn("MEDIA_ROOT is unset; using the repository media directory.");

const sha = (value) => createHash("sha256").update(value).digest("hex");
const idFor = (prefix, value) => sha(`${prefix}:${value}`).slice(0, 24);
const uuidFor = (prefix, value) => {
  const hex = sha(`${prefix}:${value}`).slice(0, 32).split("");
  hex[12] = "5";
  hex[16] = ((Number.parseInt(hex[16], 16) & 3) | 8).toString(16);
  const s = hex.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
};
const sql = (value) => value == null ? "null" : `'${String(value).replaceAll("'", "''")}'`;
const positiveInt = (value) => Number.isInteger(value) && value > 0 ? String(value) : "null";

function walk(directory, found = []) {
  let entries;
  try { entries = readdirSync(directory, { withFileTypes: true }); }
  catch (error) {
    console.warn(`[walk] Cannot read ${directory}: ${error.message}`);
    return found;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(fullPath, found);
    else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) found.push(fullPath);
  }
  return found;
}

function cleanName(value) {
  return value.replace(/[._]+/g, " ").replace(/\[[^\]]*\]/g, " ")
    .replace(/\s+/g, " ").trim();
}
function parseYear(value) {
  const match = value.match(/\b((?:19|20)\d{2})\b/);
  return match ? Number(match[1]) : null;
}
function parseMovie(relative, stem) {
  const folder = relative.split("/")[1] ?? stem;
  const source = folder !== path.basename(relative) ? folder : stem;
  const year = parseYear(source) ?? parseYear(stem);
  const name = cleanName(source
    .replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ")
    .replace(/\b(?:19|20)\d{2}\b.*$/g, " ")
    .replace(/\b(?:1080p|2160p|720p|480p|4k|bluray|brrip|webrip|web-dl|web|hdr|x264|x265|hevc|h264|aac|yts|yify)\b.*$/i, " "));
  return { name: name || cleanName(stem), year };
}
function parseEpisode(relative, stem) {
  const parts = relative.split("/");
  const showFolder = parts[1] ?? "";
  const seasonFolder = parts.length > 3 ? parts[2] : "";
  const episodeMatch = stem.match(/(?:^|[ ._\-])s(\d{1,2})[ ._\-]*e(\d{1,3})(?:[ ._\-]|$)/i)
    ?? stem.match(/(?:^|[ ._\-])(\d{1,2})x(\d{1,3})(?:[ ._\-]|$)/i);
  const seasonFolderMatch = seasonFolder.match(/(?:season|series|s)[ ._\-]*0*(\d{1,2})/i);
  const season = episodeMatch ? Number(episodeMatch[1]) : seasonFolderMatch ? Number(seasonFolderMatch[1]) : null;
  const episode = episodeMatch ? Number(episodeMatch[2]) : null;
  const name = cleanName(showFolder.replace(/\s*\((?:19|20)\d{2}\)\s*/g, " "));
  if (!name || !season || !episode) return null;
  return { name, season, episode };
}
function probe(file) {
  const raw = execFileSync("ffprobe", [
    "-v", "error", "-show_entries",
    "format=duration,format_name:stream=index,codec_type,codec_name,width,height",
    "-of", "json", file,
  ], { encoding: "utf8", timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  const data = JSON.parse(raw);
  const streams = data.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === "video");
  return {
    duration: Number.isFinite(Number(data.format?.duration)) ? Math.max(0, Math.round(Number(data.format.duration))) : null,
    width: Number.isInteger(video?.width) ? video.width : null,
    height: Number.isInteger(video?.height) ? video.height : null,
    videoCodec: video?.codec_name ?? null,
    audioTracks: streams.filter((stream) => stream.codec_type === "audio").length,
    subtitleTracks: streams.filter((stream) => stream.codec_type === "subtitle").length,
    container: data.format?.format_name ?? null,
  };
}

const now = Date.now();
const files = [
  ...walk(path.join(mediaRoot, "movies")),
  ...walk(path.join(mediaRoot, "series")),
].sort((a, b) => a.localeCompare(b));
const review = [];
const statements = ["begin;"];
let imported = 0, skippedRecent = 0, failed = 0;

console.log(`Media root: ${mediaRoot}`);
console.log(`Discovered ${files.length} video file(s); stability window: ${stabilitySeconds}s.`);

for (const file of files.slice(0, maxFiles)) {
  const relative = path.relative(mediaRoot, file).split(path.sep).join("/");
  const [section] = relative.split("/");
  const type = section === "movies" ? "film" : section === "series" ? "series" : null;
  if (!type) continue;

  let info;
  try { info = statSync(file); }
  catch (error) { failed++; console.warn(`[stat] ${relative}: ${error.message}`); continue; }
  if (now - info.mtimeMs < stabilitySeconds * 1000) {
    skippedRecent++;
    console.log(`[waiting] Recently changed: ${relative}`);
    continue;
  }
  if (info.size === 0) { review.push({ file: relative, reason: "Empty file" }); continue; }

  const stem = path.basename(file, path.extname(file));
  const parsed = type === "film" ? parseMovie(relative, stem) : parseEpisode(relative, stem);
  if (type === "series" && !parsed) {
    review.push({ file: relative, reason: "Expected a season folder and SxxEyy (or NxM) episode filename" });
    continue;
  }

  let media;
  try { media = probe(file); }
  catch (error) { failed++; review.push({ file: relative, reason: `FFprobe failed: ${error.message}` }); continue; }

  const titleName = parsed.name;
  const titleId = idFor("title", `${type}:${titleName.toLowerCase()}`);
  const titleSlug = titleName.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 110) || "untitled";
  const titleSlugWithType = `${titleSlug}-${type}`;
  const assetId = uuidFor("media-asset", relative);
  const sourceId = uuidFor("video-source", relative);
  const durationMinutes = media.duration == null ? "null" : String(Math.max(1, Math.round(media.duration / 60)));
  const mime = mimeTypes[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const releaseYear = type === "film" ? parsed.year : null;

  statements.push(`
insert into public.titles (id, slug, name, media_type, release_year, runtime_minutes, status, updated_at)
values (${sql(titleId)}, ${sql(titleSlugWithType)}, ${sql(titleName)}, ${sql(type)}, ${releaseYear ?? "null"}, ${durationMinutes}, 'published', now())
on conflict (id) do update set
  name = excluded.name,
  release_year = coalesce(public.titles.release_year, excluded.release_year),
  runtime_minutes = coalesce(public.titles.runtime_minutes, excluded.runtime_minutes),
  status = case when public.titles.status = 'archived' then 'archived' else 'published' end,
  updated_at = now();
`);

  if (type === "film") {
    statements.push(`
insert into public.media_assets (id, title_id, asset_type, storage_key, mime_type, width, height, duration_seconds)
values (${sql(assetId)}, ${sql(titleId)}, 'video', ${sql(relative)}, ${sql(mime)}, ${positiveInt(media.width)}, ${positiveInt(media.height)}, ${media.duration ?? "null"})
on conflict (id) do update set title_id=excluded.title_id, storage_key=excluded.storage_key,
mime_type=excluded.mime_type, width=excluded.width, height=excluded.height, duration_seconds=excluded.duration_seconds;
`);
  } else {
    const seasonId = uuidFor("season", `${titleId}:season:${parsed.season}`);
    const episodeId = idFor("episode", `${titleId}:season:${parsed.season}:episode:${parsed.episode}`);
    statements.push(`
insert into public.seasons (id, title_id, season_number, name)
values (${sql(seasonId)}, ${sql(titleId)}, ${parsed.season}, ${sql(`Season ${parsed.season}`)})
on conflict (title_id, season_number) do update set name=excluded.name;
insert into public.episodes (id, season_id, episode_number, name, runtime_minutes)
values (${sql(episodeId)}, ${sql(seasonId)}, ${parsed.episode}, ${sql(stem)}, ${durationMinutes})
on conflict (id) do update set name=excluded.name, runtime_minutes=excluded.runtime_minutes;
insert into public.media_assets (id, episode_id, asset_type, storage_key, mime_type, width, height, duration_seconds)
values (${sql(assetId)}, ${sql(episodeId)}, 'video', ${sql(relative)}, ${sql(mime)}, ${positiveInt(media.width)}, ${positiveInt(media.height)}, ${media.duration ?? "null"})
on conflict (id) do update set episode_id=excluded.episode_id, storage_key=excluded.storage_key,
mime_type=excluded.mime_type, width=excluded.width, height=excluded.height, duration_seconds=excluded.duration_seconds;
`);
  }
  statements.push(`
insert into public.video_sources (id, media_asset_id, source_type, source_url, is_default, width, height)
values (${sql(sourceId)}, ${sql(assetId)}, 'mp4', ${sql(`/media/${relative}`)}, true, ${positiveInt(media.width)}, ${positiveInt(media.height)})
on conflict (id) do update set media_asset_id=excluded.media_asset_id, source_url=excluded.source_url,
is_default=true, width=excluded.width, height=excluded.height;
`);
  imported++;
  console.log(`[ready] ${relative} | ${media.width ?? "?"}x${media.height ?? "?"} | ${media.videoCodec ?? "unknown"} | audio:${media.audioTracks} subs:${media.subtitleTracks}`);
}

statements.push("commit;");
if (dryRun) console.log(`Dry run: ${imported} ready, ${skippedRecent} still changing, ${review.length} need review, ${failed} failed. No database writes made.`);
else if (imported) {
  execFileSync("psql", ["--dbname", databaseUrl, "--set", "ON_ERROR_STOP=1"], {
    input: statements.join("\n"), encoding: "utf8", stdio: ["pipe", "inherit", "inherit"],
  });
  console.log(`Imported/updated ${imported} media file(s).`);
} else console.log("No stable media files ready to import.");

if (review.length) {
  console.log("\nReview queue:");
  for (const item of review) console.log(`- ${item.file}: ${item.reason}`);
}
console.log(`Summary: discovered=${files.length}, processed=${imported}, recent=${skippedRecent}, review=${review.length}, failed=${failed}.`);
