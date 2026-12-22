# Server analytics

The signed-in owner views snapshots from a host-side systemd collector. The website reads JSON through its existing `/lore-data` mount and does not use the Docker socket, host system tools, or Minecraft admin credentials. The collector writes completed snapshots atomically. The dashboard refreshes them every minute and marks old readings as stale.

Run `bash Analytics/install.sh` as the homelab account on the server. It assigns dashboard access to the sole existing Planner account on first install. If several accounts use Planner, place the intended Planner `owner_id` in `.analytics/owner-key` in the Lore data directory before installation. The web app also accepts `Analytics__OwnerKey` and `Analytics__Directory` overrides.

- Host usage, Docker state, and Minecraft status are collected every two minutes. The Minecraft status response supplies reachability, players, and reported server version. The collector also reads tick timing through the game's existing local RCON client where available.
- The storage scan runs every six hours. It uses allocated blocks, counts hard links once on each physical branch, and attributes shared files to media libraries before downloads. Media titles aggregate by movie, TV show, or manga series.
- Maintenance runs hourly. It reads APT, Snap, and fwupd update candidates, compares container tags to running image digests, and checks backup archives, the backup timer, Minecraft world backup age, certificates, SnapRAID, and available SMART warnings. Digest pins are compared to the deployed image. Registry comparisons do not pull or deploy images. The collector reports missing backup evidence as unconfirmed coverage. For a completed Lore / Planner restore drill, record the verification time as `verifiedAt` in `.analytics/verified-restore.json`.

Check a collector with `journalctl --user -u hiileike-analytics@storage.service` and `systemctl --user list-timers 'hiileike-analytics-*'`. In Development, signed-in users can open an empty preview when Analytics is unconfigured. To read local snapshots, configure their directory and the owner's key. Configured readings always require the owner account.
