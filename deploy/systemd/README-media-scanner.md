# Cypher-Stream media scanner

The scanner indexes video files from `media/movies/` and `media/series/` into the existing catalogue tables. It never moves or deletes media.

## Supported layout

```text
media/
  movies/
    Ambulance (2022)/Ambulance (2022).mkv
  series/
    Reacher/
      Season 01/Reacher.S01E01.mkv
      Season 02/Reacher.S02E01.mkv
```

Series episodes must include `SxxEyy` (for example `S01E03`) or `1x03` in the filename. A season folder such as `Season 01` is also supported. Files that cannot be parsed are printed in the review queue rather than guessed.

## Requirements

- Node.js 20 or newer
- `ffprobe` from FFmpeg
- PostgreSQL client (`psql`)
- `DATABASE_URL` in `/etc/cypher-stream-local.env`

## Manual scan

From the repository root:

```bash
set -a
source /etc/cypher-stream-local.env
set +a
MEDIA_ROOT="$PWD/media" node scripts/scan-media.mjs --dry-run
MEDIA_ROOT="$PWD/media" node scripts/scan-media.mjs
```

The scanner ignores files modified within the last 60 seconds by default. Adjust with `MEDIA_STABILITY_SECONDS`. FFprobe runs one file at a time to keep CPU and memory use low.

## Enable the 30-minute systemd schedule

After deploying the repository to `/home/cipher/Documents/Dev-projects/cypher-stream-local` and confirming the environment file and dependencies:

```bash
sudo install -m 0644 deploy/systemd/cypher-stream-media-scan.service /etc/systemd/system/
sudo install -m 0644 deploy/systemd/cypher-stream-media-scan.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cypher-stream-media-scan.timer
```

Run or inspect it:

```bash
sudo systemctl start cypher-stream-media-scan.service
systemctl list-timers cypher-stream-media-scan.timer
journalctl -u cypher-stream-media-scan.service -n 100 --no-pager
```

A non-blocking `flock` prevents overlapping scans. The timer runs three minutes after boot and then every 30 minutes. The service runs at low CPU and I/O priority.

## Safety and idempotency

- Stable IDs are derived from catalogue identity and relative media paths.
- Existing catalogue records are updated rather than blindly re-created.
- FFprobe failures and unrecognized episode names are reported for review.
- Artwork and cache directories are outside the scanned roots.
- The scanner does not hash full media files, transcode, rename, move, or delete anything.
