# Server analytics

The signed-in owner views snapshots from a host-side systemd collector. The website reads JSON through its existing `/lore-data` mount and does not use the Docker socket, host system tools, or Minecraft admin credentials. The collector writes completed snapshots atomically. The dashboard refreshes them every minute and marks old readings as stale.

Run `bash Analytics/install.sh` as the homelab account on the server. It assigns dashboard access to the sole existing Planner account on first install. If several accounts use Planner, place the intended Planner `owner_id` in `.analytics/owner-key` in the Lore data directory before installation. The web app also accepts `Analytics__OwnerKey` and `Analytics__Directory` overrides.

- Host usage, Docker state, and Minecraft status are collected every two minutes. The Minecraft status response supplies reachability, players, and reported server version. The collector also reads tick timing through the game's existing local RCON client where available.
- The storage scan runs every six hours. It uses allocated blocks, counts hard links once on each physical branch, attributes shared files to media libraries before downloads, and retains up to 91 days of pool usage. Media titles aggregate by movie, TV show, or manga series.
- Maintenance runs hourly. It reads existing Ubuntu package indices, public certificate expiry, backup archives, and accessible drive readings. Package checks use the host's existing APT refresh schedule. For a completed restore drill, place `{"verifiedAt":"2026-12-21T21:00:00Z"}` in `.analytics/verified-restore.json` with the actual verification time.

Check a collector with `journalctl --user -u hiileike-analytics@storage.service` and `systemctl --user list-timers 'hiileike-analytics-*'`. The dashboard can read snapshots without bringing up the collectors on a development machine.
