#!/usr/bin/env bash
set -euo pipefail
umask 027

src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
collector="$HOME/homelab/core/analytics"
units="$HOME/.config/systemd/user"
output=/mnt/storage/appdata/hiileikehome/lore-builder/.analytics

mountpoint -q -- /mnt/storage
install -d -m 0750 -- "$collector" "$output"
install -d -- "$units"

if [[ ! -s "$output/owner-key" ]]; then
    owner=$(docker exec --user postgres postgresql psql -X -At -v ON_ERROR_STOP=1 \
        -U hiileike -d hiileikehome_db -c 'SELECT owner_id FROM planner.workspaces')
    if [[ ! "$owner" =~ ^[A-F0-9]{64}$ ]]; then
        printf 'Set the dashboard owner in %s/owner-key before installing.\n' "$output" >&2
        exit 1
    fi
    printf '%s\n' "$owner" > "$output/owner-key"
fi

staged=$(mktemp -- "$collector/.collect-XXXXXXXX")
trap 'rm -f -- "$staged"' EXIT
install -m 0640 -- "$src/collect.py" "$staged"
mv -T -- "$staged" "$collector/collect.py"
install -m 0644 -- "$src"/*.service "$src"/*.timer "$units/"
systemctl --user daemon-reload
systemctl --user enable --now hiileike-analytics-{health,maintenance,storage}.timer
systemctl --user start --no-block hiileike-analytics@{health,maintenance,storage}.service
