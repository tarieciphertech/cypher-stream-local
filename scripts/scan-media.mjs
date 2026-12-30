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

if (!databaseUrl) throw new Error("DATABASE_URL is required, including for --dry-run so existing catalogue identities can be checked.");
if (!process.env.MEDIA_ROOT) console.warn("MEDIA_ROOT is unset; using the repository media directory.");

const hashFor = (prefix, value) => createHash("sha256").update(prefix + ":" + value).digest("hex");
const idFor = (prefix, value) => hashFor(prefix, value).slice(0, 24);
const uuidFor = (prefix, value) => {
  const hex = hashFor(prefix, value).slice(0, 32).split("");
  hex[12] = "5";
  hex[16] = ((Number.parseInt(hex[16], 16) & 3) | 8).toString(16);
  const s = hex.join("");
  return s.slice(0, 8) + "-" + s.slice(8, 12) + "-" + s.slice(12, 16) + "-" + s.slice(16, 20) + "-" + s.slice(20);
};
const sql = (value) => value == null ? "null" : "'" + String(value).replaceAll("'", "''") + "'";
const positiveInt = (value) => Number.isInteger(value) && value > 0 ? String(value) : "null";
const slugify = (value) => String(value).toLowerCase().normalize("NFKD")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 110) || "untitled";

function walk(directory, found = []) {
  let entries;
  try { entries = readdirSync(directory, { withFileTypes: true }); }
  catch (error) {
    if (error.code !== "ENOENT") console.warn("[walk] Cannot read " + directory + ": " + error.message);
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
  return value.replace(/[._]+/g, " ").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
}
function canonicalName(value) {
  return cleanName(value).replace(/\s*\((?:19|20)\d{2}\)\s*$/i, "")
    .replace(/\s+(?:19|20)\d{2}\s*$/i, "").trim().toLowerCase();
}
function parseYear(value) {
  const match = value.match(/\b((?:19|20)\d{2})\b/);
  return match ? Number(match[1]) : null;
}
function parseMovie(relative, stem) {
  const parts = relative.split("/");
  const folder = parts.length > 2 ? parts[1] : stem;

  // Remove bracketed release tags before extracting the title.
  const cleanedFolder = folder.replace(/\[[^\]]*\]/g, " ");
  const year = parseYear(cleanedFolder) ?? parseYear(stem);

  let name = cleanName(cleanedFolder
    .replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ")
    .replace(/\b(?:19|20)\d{2}\b.*$/g, " ")
    .replace(/\b(?:1080p|2160p|720p|480p|4k|bluray|brrip|webrip|web-dl|web|hdr|x264|x265|hevc|h264|aac(?:[0-9.]+)?|ddp(?:[0-9.]+)?|yts(?:\.mx)?|yify|etrg|bokutox|bone)\b.*$/i, " ")
    .replace(/[-]+/g, " "));

  if (!name) name = cleanName(stem);

  return { name, year };
}
function parseEpisode(relative, stem) {
  const parts = relative.split("/");
  const showFolder = parts[1] || "";
  const seasonFolder = parts.slice(2, -1).find((part) => /(?:season|series|^s)[ ._-]*0*\d+/i.test(part)) || "";

  // Prefer the show name embedded in the episode filename. Media folders often
  // contain release labels (e.g. "Reacher.S02.COMPLETE.720p..."), not show names.
  const compound = stem.match(/^(.*?)[ ._-]+s(\d{1,2})[ ._-]*e(\d{1,3})(?:[ ._-]|$)/i)
    ?? stem.match(/^(.*?)[ ._-]+(\d{1,2})x(\d{1,3})(?:[ ._-]|$)/i);
  const seasonMatch = seasonFolder.match(/(?:season|series|s)[ ._-]*0*(\d{1,2})/i)
    ?? showFolder.match(/(?:season|series|s)[ ._-]*0*(\d{1,2})/i);
  const episodeMatch = stem.match(/(?:^|[ ._-])(?:e|ep|episode)[ ._-]*0*(\d{1,3})(?:[ ._-]|$)/i);
  const season = compound ? Number(compound[2]) : seasonMatch ? Number(seasonMatch[1]) : null;
  const episode = compound ? Number(compound[3]) : episodeMatch ? Number(episodeMatch[1]) : null;

  // Fallback for E##-only filenames: strip season/release information from
  // the parent folder so "The Chi Season 1 Complete..." resolves to "The Chi".
  const folderName = cleanName(showFolder
    .replace(/\s*\((?:19|20)\d{2}\)\s*/g, " ")
    .replace(/(?:season|series|s)[ ._-]*0*\d+\b.*$/i, " "));
  const filenameName = compound ? cleanName(compound[1]) : "";
  const name = filenameName || folderName;

  if (!name || !Number.isInteger(season) || season < 1 || !Number.isInteger(episode) || episode < 1) return null;
  return { name, season, episode };
}
function probe(file) {
  const raw = execFileSync("ffprobe", ["-v", "error", "-show_entries",
    "format=duration,format_name:stream=index,codec_type,codec_name,width,height", "-of", "json", file],
    { encoding: "utf8", timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
  const data = JSON.parse(raw), streams = data.streams ?? [];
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
function queryJson(query) {
  return execFileSync("psql", ["--no-psqlrc", "--tuples-only", "--no-align", "--set", "ON_ERROR_STOP=1",
    "--set", "default_transaction_read_only=on", "--dbname", databaseUrl, "--command", query],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).trim();
}
function resolveTitle(parsed, type, titles) {
  const target = canonicalName(parsed.name);
  let matches = titles.filter((t) => t.media_type === type && canonicalName(t.name) === target);
  if (type === "film" && parsed.year != null) {
    const byYear = matches.filter((t) => Number(t.release_year) === parsed.year);
    if (byYear.length) matches = byYear;
    else matches = matches.filter((t) => t.release_year == null);
  }
  if (matches.length === 1) return { title: matches[0] };
  if (matches.length > 1) return { reason: "Ambiguous catalogue match: " + matches.map((t) => t.name + " [" + t.id + "]").join(", ") };
  return { title: null };
}
function uniqueSlug(name, type, used) {
  const base = slugify(name) + "-" + type;
  let candidate = base, n = 2;
  while (used.has(candidate)) candidate = base + "-" + n++;
  used.add(candidate);
  return candidate;
}

const titleRows = JSON.parse(queryJson(
  "select coalesce(json_agg(row_to_json(t)), '[]'::json)::text from (select id, slug, name, media_type, release_year, runtime_minutes, status from public.titles order by name) t"
) || "[]");
const seasonRows = JSON.parse(queryJson("select coalesce(json_agg(row_to_json(s)), '[]'::json)::text from (select id, title_id, season_number from public.seasons) s") || "[]");
const episodeRows = JSON.parse(queryJson("select coalesce(json_agg(row_to_json(e)), '[]'::json)::text from (select id, season_id, episode_number from public.episodes) e") || "[]");
const usedSlugs = new Set(titleRows.map((t) => t.slug));
const now = Date.now();
const files = [...walk(path.join(mediaRoot, "movies")), ...walk(path.join(mediaRoot, "series"))].sort((a, b) => a.localeCompare(b));
const review = [], statements = ["begin;"];
let ready = 0, skippedRecent = 0, failed = 0, matchedExisting = 0, newTitles = 0;

console.log("Media root: " + mediaRoot);
console.log("Catalogue titles loaded: " + titleRows.length);
console.log("Discovered " + files.length + " video file(s); stability window: " + stabilitySeconds + "s.");

for (const file of files.slice(0, maxFiles)) {
  const relative = path.relative(mediaRoot, file).split(path.sep).join("/");
  const section = relative.split("/")[0];
  const type = section === "movies" ? "film" : section === "series" ? "series" : null;
  if (!type) continue;
  let info;
  try { info = statSync(file); }
  catch (error) { failed++; console.warn("[stat] " + relative + ": " + error.message); continue; }
  if (now - info.mtimeMs < stabilitySeconds * 1000) { skippedRecent++; continue; }
  if (info.size === 0) { review.push({ file: relative, reason: "Empty file" }); continue; }

  const stem = path.basename(file, path.extname(file));
  const parsed = type === "film" ? parseMovie(relative, stem) : parseEpisode(relative, stem);
  if (!parsed || !parsed.name) {
    review.push({ file: relative, reason: type === "series"
      ? "Cannot identify season and episode; expected SxxEyy, NxM, or E## inside a season folder"
      : "Cannot identify film title from folder or filename" });
    continue;
  }
  const resolved = resolveTitle(parsed, type, titleRows);
  if (resolved.reason) { review.push({ file: relative, reason: resolved.reason }); continue; }

  let media;
  try { media = probe(file); }
  catch (error) { failed++; review.push({ file: relative, reason: "FFprobe failed: " + error.message }); continue; }

  let title = resolved.title;
  const isNewTitle = !title;
  const titleId = title ? title.id : idFor("title", type + ":" + parsed.name.toLowerCase());
  if (title) matchedExisting++;
  else {
    const slug = uniqueSlug(parsed.name, type, usedSlugs);
    title = { id: titleId, slug, name: parsed.name, media_type: type, release_year: parsed.year, runtime_minutes: null, status: "published" };
    titleRows.push(title);
    newTitles++;
    statements.push(
      "insert into public.titles (id, slug, name, media_type, release_year, runtime_minutes, status, updated_at) values (" +
      [sql(titleId), sql(slug), sql(parsed.name), sql(type), parsed.year ?? "null",
        type === "film" && media.duration != null ? Math.max(1, Math.round(media.duration / 60)) : "null",
        "'published'", "now()"].join(", ") +
      ") on conflict (id) do update set release_year=coalesce(public.titles.release_year, excluded.release_year), " +
      "runtime_minutes=coalesce(public.titles.runtime_minutes, excluded.runtime_minutes), updated_at=now();"
    );
  }

  const durationMinutes = media.duration == null ? "null" : String(Math.max(1, Math.round(media.duration / 60)));
  const mime = mimeTypes[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const assetId = uuidFor("asset", relative);
  const sourceId = uuidFor("source", relative);

  if (!isNewTitle) {
    statements.push("update public.titles set release_year=coalesce(release_year, " +
      (type === "film" ? (parsed.year ?? "null") : "null") + "), runtime_minutes=coalesce(runtime_minutes, " +
      (type === "film" ? durationMinutes : "null") + "), updated_at=now() where id=" + sql(titleId) + ";");
  }

  if (type === "film") {
    statements.push(
      "insert into public.media_assets (id, title_id, asset_type, storage_key, mime_type, width, height, duration_seconds) values (" +
      [sql(assetId), sql(titleId), "'video'", sql(relative), sql(mime), positiveInt(media.width), positiveInt(media.height), media.duration ?? "null"].join(", ") +
      ") on conflict (id) do update set title_id=excluded.title_id, episode_id=null, storage_key=excluded.storage_key, " +
      "mime_type=excluded.mime_type, width=excluded.width, height=excluded.height, duration_seconds=excluded.duration_seconds;"
    );
  } else {
    const knownSeason = seasonRows.find((s) => s.title_id === titleId && Number(s.season_number) === parsed.season);
    const seasonId = knownSeason?.id ?? uuidFor("season", titleId + ":s" + parsed.season);
    const knownEpisode = episodeRows.find((e) => e.season_id === seasonId && Number(e.episode_number) === parsed.episode);
    const episodeId = knownEpisode?.id ?? idFor("episode", titleId + ":s" + parsed.season + ":e" + parsed.episode);
    statements.push(
      "insert into public.seasons (id, title_id, season_number, name) values (" +
      [sql(seasonId), sql(titleId), parsed.season, sql("Season " + parsed.season)].join(", ") +
      ") on conflict (title_id, season_number) do update set name=coalesce(public.seasons.name, excluded.name);"
    );
    statements.push(
      "insert into public.episodes (id, season_id, episode_number, name, runtime_minutes) values (" +
      [sql(episodeId), sql(seasonId), parsed.episode, sql(stem), durationMinutes].join(", ") +
      ") on conflict (season_id, episode_number) do update set name=coalesce(public.episodes.name, excluded.name), " +
      "runtime_minutes=coalesce(public.episodes.runtime_minutes, excluded.runtime_minutes);"
    );
    statements.push(
      "insert into public.media_assets (id, episode_id, asset_type, storage_key, mime_type, width, height, duration_seconds) values (" +
      [sql(assetId), sql(episodeId), "'video'", sql(relative), sql(mime), positiveInt(media.width), positiveInt(media.height), media.duration ?? "null"].join(", ") +
      ") on conflict (id) do update set title_id=null, episode_id=excluded.episode_id, storage_key=excluded.storage_key, " +
      "mime_type=excluded.mime_type, width=excluded.width, height=excluded.height, duration_seconds=excluded.duration_seconds;"
    );
  }

  // The current DB check permits mp4|hls|dash only. MIME type records the actual file container.
  statements.push(
    "insert into public.video_sources (id, media_asset_id, source_type, source_url, is_default, width, height) values (" +
    [sql(sourceId), sql(assetId), "'mp4'", sql("/media/" + relative), "true", positiveInt(media.width), positiveInt(media.height)].join(", ") +
    ") on conflict (id) do update set media_asset_id=excluded.media_asset_id, source_url=excluded.source_url, " +
    "is_default=true, width=excluded.width, height=excluded.height;"
  );
  ready++;
  console.log("[ready] " + relative + " | " + (media.width ?? "?") + "x" + (media.height ?? "?") +
    " | " + (media.videoCodec ?? "unknown") + " | " + (media.container ?? "unknown container") +
    " | audio:" + media.audioTracks + " subs:" + media.subtitleTracks);
}

if (dryRun) {
  console.log("Dry run: " + ready + " ready, " + matchedExisting + " matched existing titles, " +
    newTitles + " new titles proposed, " + skippedRecent + " recent, " + review.length +
    " review, " + failed + " failed. No database writes made.");
} else if (ready) {
  statements.push("commit;");
  execFileSync("psql", ["--no-psqlrc", "--dbname", databaseUrl, "--set", "ON_ERROR_STOP=1"], {
    input: statements.join("\n"), encoding: "utf8", stdio: ["pipe", "inherit", "inherit"],
  });
  console.log("Imported/updated " + ready + " media file(s).");
} else {
  console.log("No stable media files ready to import.");
}
if (review.length) {
  console.log("\nReview queue:");
  for (const item of review) console.log("- " + item.file + ": " + item.reason);
}
console.log("Summary: discovered=" + files.length + ", processed=" + ready + ", existing_titles=" +
  matchedExisting + ", new_titles=" + newTitles + ", recent=" + skippedRecent +
  ", review=" + review.length + ", failed=" + failed + ".");
