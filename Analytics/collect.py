import argparse
import datetime as dt
import glob
import json
import os
from pathlib import Path
import re
import socket
import ssl
import stat
import struct
import subprocess
import tempfile
import time
from collections import defaultdict


POOL = Path("/mnt/storage")
BRANCHES = (Path("/mnt/personal_cloud"), Path("/mnt/cloud_disk2"))
BACKUPS = POOL / "backups" / "hiileikehome" / "lore"
SMART_LOGS = Path("/var/lib/smartmontools")
UDISKS = "org.freedesktop.UDisks2"
MINECRAFT = {
    "minecraft_server": ("Forever World", 25565, Path.home() / "forever_world_server/minecraft_server/world"),
    "stoneblock_server": ("Stoneblock", 25566, Path.home() / "stoneblock_server/data/world"),
}
HOST_SERVICES = {"postgresql@16-main.service": "Host PostgreSQL", "cloudflared.service": "Host Cloudflare connector"}
RETIRED = {"concept-api", "concept-db"}
CERT_HOSTS = ("hiileike.com", "auth.hiileike.com", "stream.hiileike.com", "read.hiileike.com", "storage.hiileike.com")


def utcnow():
    return dt.datetime.now(dt.timezone.utc)


def timestamp(epoch):
    return dt.datetime.fromtimestamp(epoch, dt.timezone.utc).isoformat()


def read_json(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def write_snapshot(directory, name, snapshot):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory, delete=False) as output:
        temp = Path(output.name)
        try:
            json.dump(snapshot, output, ensure_ascii=True, separators=(",", ":"))
            output.flush()
            os.fsync(output.fileno())
            temp.chmod(0o640)
            temp.replace(directory / (name + ".json"))
        finally:
            temp.unlink(missing_ok=True)


def command(*args, timeout=12, input_file=None):
    return subprocess.run(
        args, stdin=input_file or subprocess.DEVNULL, capture_output=True,
        text=True, encoding="utf-8", errors="replace", timeout=timeout, check=True,
    ).stdout.strip()


def attempt(function, fallback=None):
    try:
        return function()
    except (OSError, ValueError, KeyError, IndexError, ImportError, subprocess.SubprocessError):
        return fallback


class DiskScan:
    def __init__(self):
        self.links = set()
        self.files = 0
        self.bytes = 0
        self.errors = 0
        self.started = time.monotonic()
        self.checkpoint = self.started
        self.previous = 0

    def permission_error(self, error):
        if error.errno != 2:
            self.errors += 1

    def file(self, path):
        try:
            entry = path.lstat()
        except OSError as error:
            self.permission_error(error)
            return 0
        if not stat.S_ISREG(entry.st_mode):
            return 0
        if entry.st_nlink > 1:
            key = (entry.st_dev, entry.st_ino)
            if key in self.links:
                return 0
            self.links.add(key)
        size = entry.st_blocks * 512
        self.files += 1
        self.bytes += size
        now = time.monotonic()
        if now - self.checkpoint >= 120:
            stall = " [WARN] no growth since last checkpoint" if self.bytes == self.previous else ""
            print(f"Storage scan: {now - self.started:.0f}s, {self.files} files, {self.bytes} allocated bytes{stall}", flush=True)
            self.previous = self.bytes
            self.checkpoint = now
        return size

    def folder(self, path):
        if path.is_symlink() or not path.exists():
            return 0
        if not path.is_dir():
            return self.file(path)
        return sum(
            self.file(Path(folder) / name)
            for folder, _, files in os.walk(path, onerror=self.permission_error)
            for name in files
        )

    def titles(self, relative, source_folders=False):
        totals = defaultdict(int)
        for branch in BRANCHES:
            folder = branch / relative
            if not folder.is_dir():
                continue
            for child in sorted(folder.iterdir()):
                if child.name.startswith(".") or child.is_symlink():
                    continue
                if source_folders and child.is_dir():
                    for title in sorted(child.iterdir()):
                        if title.name.startswith(".") or title.is_symlink():
                            continue
                        totals[title.name] += self.folder(title)
                else:
                    name = child.name if child.is_dir() else child.stem
                    totals[name] += self.folder(child)
        ranked = sorted(totals.items(), key=lambda row: (-row[1], row[0].casefold()))
        return {
            "bytes": sum(totals.values()),
            "count": len(totals),
            "titles": [{"name": name, "bytes": size} for name, size in ranked[:25] if size > 0],
        }

    def total(self, relative):
        return sum(self.folder(branch / relative) for branch in BRANCHES)


def storage(directory):
    if not all(path.is_mount() for path in (POOL, *BRANCHES)):
        raise RuntimeError("Storage pool or a data branch is missing a mount.")
    print("Storage scan started: 0 files, 0 bytes", flush=True)
    scan = DiskScan()
    shows = {"name": "TV shows", **scan.titles("media/TV Shows")}
    movies = {"name": "Movies", **scan.titles("media/Movies")}
    manga = {"name": "Manga series", **scan.titles("media/Manga", source_folders=True)}
    downloads = [
        {"name": "Media downloads", "bytes": scan.total("media/downloads")},
        {"name": "Incoming", "bytes": scan.total("incoming")},
    ]
    personal = [
        {"name": relative, "bytes": scan.total(relative)}
        for relative in ("Photos", "Art", "Personal", "MinecraftBackups", "backups", "appdata")
    ]
    groups = [
        {"name": name, "bytes": sum(child["bytes"] for child in children), "children": children}
        for name, children in (("Jellyfin", [shows, movies]), ("Suwayomi / Mihon", [manga]),
                               ("Downloads", downloads), ("Personal and app data", personal))
    ]
    info = os.statvfs(POOL)
    total, used, free = (info.f_blocks * info.f_frsize, (info.f_blocks - info.f_bfree) * info.f_frsize,
                         info.f_bavail * info.f_frsize)
    now = utcnow()
    cutoff = (now - dt.timedelta(days=91)).isoformat()
    previous = read_json(directory / "storage.json").get("history", [])
    history = [point for point in previous if point["at"] >= cutoff]
    history.append({"at": now.isoformat(), "used": used})
    print(f"Storage scan finished: {scan.files} files, {scan.bytes} allocated bytes, {scan.errors} unreadable entries", flush=True)
    return {
        "collectedAt": now.isoformat(), "total": total, "used": used, "free": free, "reserve": total - used - free,
        "groups": groups, "scanErrors": scan.errors, "history": history[-400:],
    }


def read_cpu():
    cpu = [int(item) for item in Path("/proc/stat").read_text().splitlines()[0].split()[1:9]]
    return sum(cpu), cpu[3] + cpu[4]


def temperature(pattern):
    for path in sorted(glob.glob(pattern)):
        if value := attempt(lambda: int(Path(path).read_text())):
            return round(value / 1000, 1)
    return None


def host_metrics():
    start_total, start_idle = read_cpu()
    time.sleep(.25)
    end_total, end_idle = read_cpu()
    elapsed = end_total - start_total
    memory = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
    total = int(memory["MemTotal"].split()[0]) * 1024
    cpu_temp = None
    for hwmon in Path("/sys/class/hwmon").glob("hwmon*"):
        if (hwmon / "name").read_text().strip() in {"k10temp", "coretemp"}:
            cpu_temp = temperature(str(hwmon / "temp1_input"))
            break
    return {
        "cpu": round(100 * (1 - (end_idle - start_idle) / elapsed)) if elapsed else None,
        "memUsed": total - int(memory["MemAvailable"].split()[0]) * 1024,
        "memTotal": total, "temperature": cpu_temp,
        "uptime": int(float(Path("/proc/uptime").read_text().split()[0])),
    }


def pool_history(directory, previous):
    now = utcnow()
    cutoff = (now - dt.timedelta(days=91)).isoformat()
    points = previous.get("poolHistory") or read_json(directory / "storage.json").get("history", [])
    history = [point for point in points if point["at"] >= cutoff]
    if history and now - dt.datetime.fromisoformat(history[-1]["at"]) < dt.timedelta(minutes=30):
        return history
    if POOL.is_mount():
        pool = os.statvfs(POOL)
        history.append({"at": now.isoformat(), "used": (pool.f_blocks - pool.f_bfree) * pool.f_frsize})
    return history[-4400:]


def varint(value):
    encoded = bytearray()
    while value >= 128:
        encoded.append((value & 127) | 128)
        value >>= 7
    encoded.append(value)
    return bytes(encoded)


def read_varint(stream):
    value = 0
    for shift in range(0, 35, 7):
        chunk = stream.read(1)
        if not chunk:
            raise ValueError("Incomplete Minecraft status response")
        value |= (chunk[0] & 127) << shift
        if chunk[0] < 128:
            return value
    raise ValueError("Invalid Minecraft status response")


def minecraft_status(port):
    started = time.monotonic()
    with socket.create_connection(("127.0.0.1", port), timeout=3) as connection, connection.makefile("rb") as stream:
        address = b"localhost"
        handshake = b"\x00" + varint(767) + varint(len(address)) + address + struct.pack(">H", port) + b"\x01"
        connection.sendall(varint(len(handshake)) + handshake + b"\x01\x00")
        size = read_varint(stream)
        if not 1 <= size <= 65536 or read_varint(stream) != 0:
            raise ValueError("Invalid Minecraft status packet")
        length = read_varint(stream)
        if not 1 <= length < size:
            raise ValueError("Invalid Minecraft status payload length")
        reply = json.loads(stream.read(length))
    players = reply.get("players", {})
    return {
        "Status response": f"{(time.monotonic() - started) * 1000:.0f} ms",
        "Players": f'{players["online"]} / {players["max"]}' if "online" in players and "max" in players else "Unavailable",
        "Server version": reply.get("version", {}).get("name", "Unavailable"),
    }


def minecraft_backup(name):
    folder = POOL / "MinecraftBackups" / name
    return max((item.stat().st_mtime for item in folder.iterdir() if item.is_file()), default=0)


def minecraft_ticks(container):
    output = attempt(lambda: command("docker", "exec", container, "rcon-cli", "tick query", timeout=5), "")
    metrics = {}
    if rate := re.search(r"Target tick rate: (\d+(?:\.\d+)?)", output):
        metrics["Target tick rate"] = rate.group(1) + " TPS"
    if mspt := re.search(r"Average time per tick: (\d+(?:\.\d+)?)ms", output):
        metrics["Average tick time"] = mspt.group(1) + " ms"
    return metrics


def host_service(unit, name):
    output = command("systemctl", "show", unit, "-p", "LoadState", "-p", "ActiveState", "-p", "SubState", "-p", "NRestarts")
    fields = dict(line.split("=", 1) for line in output.splitlines())
    if fields.get("LoadState") == "not-found":
        return None
    active = fields.get("ActiveState", "unknown")
    detail = fields.get("SubState", "unknown")
    status = "running" if active == "active" else "degraded" if active == "activating" else "offline"
    return {"id": unit, "name": name, "category": "Other", "state": status,
            "metrics": {"Unit state": f"{active} / {detail}", "Restart count": int(fields.get("NRestarts", 0))}}


def service_health(directory):
    previous = read_json(directory / "health.json")
    history = pool_history(directory, previous)
    container_ids = command("docker", "ps", "-aq").splitlines()
    if not container_ids:
        return {"collectedAt": utcnow().isoformat(), "host": host_metrics(), "services": [], "poolHistory": history}
    pattern = '{{json .Name}}{{printf "\t"}}{{json .State}}{{printf "\t"}}{{json .RestartCount}}{{printf "\t"}}{{json .Config.Image}}'
    result = command("docker", "inspect", "--format", pattern, *container_ids)
    stats = attempt(lambda: command("docker", "stats", "--no-stream", "--format", "{{json .}}"), "")
    rows = (json.loads(line) for line in stats.splitlines())
    usage = {row["Name"]: row for row in rows if row.get("Name")}
    before = {row["id"]: row for row in previous.get("services", [])}
    services = []
    for line in result.splitlines():
        name, state, restarts, image = (json.loads(field) for field in line.split("\t"))
        name = name.lstrip("/")
        if name in RETIRED and not state["Running"]:
            continue
        game = MINECRAFT.get(name)
        category = "Minecraft" if game else "Other" if name == "cloudflared" else "Docker"
        health = state.get("Health", {}).get("Status")
        running = state["Running"]
        status = "offline" if not running else {"healthy": "healthy", "unhealthy": "degraded"}.get(health, "running")
        metrics = {"Container state": state["Status"], "Image": image, "Restart count": restarts}
        if health:
            metrics["Docker health"] = health
        if running:
            metrics["Started"] = state["StartedAt"]
        if use := usage.get(name):
            metrics.update({"CPU": use["CPUPerc"], "Memory": use["MemUsage"]})
        if game:
            game_name, port, world = game
            response = attempt(lambda: minecraft_status(port)) if running else None
            if response:
                metrics.update(response)
                metrics.update(minecraft_ticks(name))
                if status == "running":
                    status = "healthy"
            elif running:
                status = "degraded"
                metrics["Status response"] = "No valid response"
            if latest := attempt(lambda: minecraft_backup(game_name)):
                metrics["Latest world backup file"] = timestamp(latest)
            if changed := attempt(lambda: (world / "level.dat").stat().st_mtime):
                metrics["World level data modified"] = timestamp(changed)
        services.append({
            "id": name, "name": game[0] if game else name, "category": category, "state": status,
            "metrics": metrics,
        })
    for unit, name in HOST_SERVICES.items():
        if report := attempt(lambda: host_service(unit, name)):
            services.append(report)
    for report in services:
        previous = before.get(report["id"], {})
        changes = previous.get("changes", [])[-4:]
        restarts = report["metrics"]["Restart count"]
        if previous and (previous["state"] != report["state"] or previous["metrics"]["Restart count"] != restarts):
            changes.append({"at": utcnow().isoformat(), "state": report["state"], "restarts": restarts})
        report["changes"] = changes
    services.sort(key=lambda row: (row["state"] not in {"offline", "degraded"}, row["category"], row["name"].casefold()))
    return {"collectedAt": utcnow().isoformat(), "host": host_metrics(), "services": services, "poolHistory": history}


def notice(title, category, severity, detail, action):
    return {"name": title, "category": category, "state": severity, "detail": detail, "action": action}


def package_updates():
    import apt
    import apt_pkg

    names = []
    for package in apt.Cache():
        if not package.is_upgradable or not package.candidate or not package.installed:
            continue
        if any(
            apt_pkg.version_compare(version.version, package.installed.version) > 0
            and apt_pkg.version_compare(version.version, package.candidate.version) <= 0
            and any(origin.origin == "Ubuntu" and origin.archive.endswith("-security") for origin in version.origins)
            for version in package.versions
        ):
            names.append(package.name)
    return sorted(names)


def tls_expiry(hostname):
    with socket.create_connection((hostname, 443), timeout=3) as connection:
        with ssl.create_default_context().wrap_socket(connection, server_hostname=hostname) as session:
            return ssl.cert_time_to_seconds(session.getpeercert()["notAfter"])


def read_backups(directory):
    candidates = sorted(BACKUPS.glob("*/manifest.json"), reverse=True)
    for manifest in candidates:
        dump, pictures = (manifest.parent / "lore.dump", manifest.parent / "pictures.tar")
        if read_json(manifest).get("format") != "hiileike-lore-backup-v1" or not dump.is_file() or not pictures.is_file():
            continue
        date = read_json(manifest).get("completed_at")
        listing = attempt(lambda: command("pg_restore", "--list", str(dump)))
        coverage = {schema: f" SCHEMA - {schema} " in listing for schema in ("lore", "planner")} if listing else None
        break
    else:
        date, coverage = None, None
    timer = attempt(lambda: command("systemctl", "--user", "show", "hiileike-lore-backup.timer", "-p", "NextElapseUSecRealtime", "--value"))
    restore = read_json(directory / "verified-restore.json")
    return {"lastBackup": date, "coverage": coverage, "lastRestore": restore.get("verifiedAt"), "nextBackup": timer}


def hardware_temperatures():
    readings = {}
    for sensor in Path("/sys/class/hwmon").glob("hwmon*"):
        device = sensor / "device"
        driver = attempt(lambda: (sensor / "name").read_text().strip())
        if driver in {"nvme", "drivetemp"} and device.exists():
            value = temperature(str(sensor / "temp1_input"))
            if value is not None:
                readings[device.resolve()] = value
    return readings


def udisks_property(path, interface, name):
    def read():
        output = command("busctl", "--json=short", "get-property", UDISKS, path, f"{UDISKS}.{interface}", name, timeout=3)
        return json.loads(output)["data"]

    return attempt(read)


def nvme_smart(name):
    drive = udisks_property(f"/org/freedesktop/UDisks2/block_devices/{name}", "Block", "Drive")
    if not drive or drive == "/":
        return {}
    updated = udisks_property(drive, "NVMe.Controller", "SmartUpdated")
    warnings = udisks_property(drive, "NVMe.Controller", "SmartCriticalWarning")
    temp_kelvin = udisks_property(drive, "NVMe.Controller", "SmartTemperature")
    if not updated:
        return {}
    return {"smartAt": timestamp(updated), "source": "UDisks SMART",
            "temperature": round(temp_kelvin - 273.15, 1) if temp_kelvin else None,
            "criticalWarnings": warnings}


def ata_smart(name):
    properties = attempt(lambda: command("udevadm", "info", "--query=property", f"--name=/dev/{name}", timeout=4), "")
    fields = dict(line.split("=", 1) for line in properties.splitlines() if "=" in line)

    def identifier(value):
        return re.sub(r"[^a-zA-Z0-9]", "", value).casefold()

    serials = {identifier(fields.get(key, "")) for key in ("ID_SERIAL_SHORT", "ID_SCSI_SERIAL", "ID_WWN", "ID_SERIAL")}
    logs = [path for path in SMART_LOGS.glob("attrlog.*.csv") if any(
        len(serial) > 5 and identifier(path.stem.removesuffix(".ata").removesuffix(".scsi")).endswith(serial)
        for serial in serials
    )]
    if len(logs) != 1:
        return {}
    with logs[0].open("rb") as source:
        source.seek(max(logs[0].stat().st_size - 8192, 0))
        lines = source.read(8192).decode("ascii", errors="replace").splitlines()
    if not lines:
        return {}
    stamp, _, attributes = lines[-1].partition("\t")
    updated = dt.datetime.fromisoformat(stamp.rstrip(";")).astimezone(dt.timezone.utc)
    raw = {int(key): int(value) for key, value in re.findall(r"(?:^|\t)(\d+);\d+;(\d+);", attributes)}
    explicit = re.search(r"(?:^|\t)temperature;(\d+);", attributes)
    # The ATA temperature attribute can pack historical limits alongside the current low byte.
    current = int(explicit.group(1)) if explicit else raw.get(194, raw.get(190, 0)) & 255
    return {"smartAt": updated.isoformat(), "source": "smartd",
            "temperature": current if 0 < current <= 95 else None,
            "reallocatedSectors": raw.get(5), "pendingSectors": raw.get(197), "uncorrectableSectors": raw.get(198)}


def drives():
    result = []
    sensors = hardware_temperatures()
    for name in sorted(Path("/sys/block").iterdir()):
        if not (name.name.startswith("sd") or name.name.startswith("nvme")):
            continue
        read_smart = nvme_smart if name.name.startswith("nvme") else ata_smart
        smart = attempt(lambda: read_smart(name.name), {})
        temp = sensors.get((name / "device").resolve(), smart.get("temperature"))
        result.append({"name": name.name, **smart, "temperature": temp})
    recent = max(Path("/mnt/parity/logs").glob("snapraid-*.log"), key=lambda path: path.stat().st_mtime, default=None)
    snapraid_log_at = timestamp(recent.stat().st_mtime) if recent else None
    sync_status = None
    if recent:
        with recent.open("rb") as log:
            log.seek(max(recent.stat().st_size - 8192, 0))
            if match := re.search(rb"sync_rc=(\d+) scrub_rc=(\d+)", log.read(8192)):
                sync_status = match.groups() == (b"0", b"0")
    return {"devices": result, "snapraidLogAt": snapraid_log_at, "snapraidPassed": sync_status}


def maintenance(directory):
    notices = []
    security = attempt(package_updates)
    if security is None:
        notices.append(notice("Ubuntu package checks unavailable", "Security", "degraded",
                              "The collector could not read APT security candidates.", "Check APT metadata and the collector journal."))
    elif security:
        notices.append(notice(f"{len(security)} Ubuntu security updates", "Security", "offline",
                              ", ".join(security[:25]), "Review pending security packages and install in a maintenance window."))
    apt_lists = Path("/var/lib/apt/lists")
    refreshed = attempt(lambda: Path("/var/lib/apt/periodic/update-success-stamp").stat().st_mtime)
    indexes = [item.stat().st_mtime for item in apt_lists.glob("*_InRelease")]
    latest_index = refreshed or max(indexes, default=0)
    if not latest_index or time.time() - latest_index > 172800:
        notices.append(notice("APT security data is stale", "Security", "degraded",
                              "The last package index refresh is over 48 hours old or unconfirmed.", "Check automatic APT refresh and update the index."))
    if Path("/run/reboot-required").exists():
        packages = attempt(lambda: Path("/run/reboot-required.pkgs").read_text().splitlines(), [])
        notices.append(notice("Host reboot required", "Security", "degraded", ", ".join(packages) or "Ubuntu flagged a pending reboot.",
                              "Schedule a reboot and verify the pool, services, and tunnel afterward."))
    for hostname in CERT_HOSTS:
        expires = attempt(lambda: tls_expiry(hostname))
        if expires and expires - time.time() < 21 * 86400:
            notices.append(notice(f"TLS certificate expires soon · {hostname}", "Upkeep", "degraded",
                                  timestamp(expires), "Check the certificate renewal for this public hostname."))
        elif expires is None:
            notices.append(notice(f"TLS check unavailable · {hostname}", "Upkeep", "degraded",
                                  "The host did not return a verifiable certificate.", "Check connectivity and TLS from the host."))
    backups = read_backups(directory)
    backup_time = attempt(lambda: dt.datetime.fromisoformat(backups["lastBackup"])) if backups["lastBackup"] else None
    if not backup_time or utcnow() - backup_time > dt.timedelta(hours=30):
        notices.append(notice("Recent Lore / Planner backup missing", "Backups", "offline",
                              "No completed backup in the last 30 hours.", "Check the backup timer and journal."))
    elif backups["coverage"] != {"lore": True, "planner": True}:
        notices.append(notice("Backup coverage needs verification", "Backups", "degraded",
                              "The latest archive listing did not confirm both Lore and Planner.", "Inspect the latest dump and the installed backup job."))
    if not backups["lastRestore"]:
        notices.append(notice("Restore verification remains unrecorded", "Backups", "degraded",
                              "A completed backup is available separately from a verified restore.", "Run the recovery drill on an independent copy and record verifiedAt."))
    drive_readings = drives()
    if drive_readings["snapraidPassed"] is False:
        notices.append(notice("SnapRAID reported an error", "Upkeep", "offline",
                              "The latest completed sync or scrub returned a nonzero exit code.", "Review the latest SnapRAID log."))
    for drive in drive_readings["devices"]:
        if drive.get("criticalWarnings") or drive.get("pendingSectors") or drive.get("uncorrectableSectors"):
            notices.append(notice(f"Drive needs review · {drive['name']}", "Upkeep", "degraded",
                                  "The latest available SMART sample shows a critical warning or unreadable sectors.",
                                  "Check the drive’s SMART report and verify recovery copies."))
    return {"collectedAt": utcnow().isoformat(), "aptIndexAt": timestamp(latest_index) if latest_index else None,
            "notices": notices, "backups": backups, "drives": drive_readings}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("health", "storage", "maintenance"))
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    collectors = {"health": service_health, "storage": storage, "maintenance": maintenance}
    write_snapshot(args.output, args.mode, collectors[args.mode](args.output))


if __name__ == "__main__":
    main()
