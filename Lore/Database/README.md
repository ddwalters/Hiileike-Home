# Project Notes storage

Use the existing PostgreSQL server, database `hiileikehome_db`, and schema `lore`.
Hiileike Home connects as `hiileikehome_app`, which owns its Lore and Planner schemas. PostgreSQL grants that role access to `hiileikehome_db` alone among the application databases. Authentik uses `authentik_app` and Nextcloud uses `oc_admin`, each scoped to its own database.

## Server configuration

The existing `Lore__DataDirectory=/lore-data` setting remains the attachment directory. Set the Home password in the server's private Compose environment file. The PostgreSQL administrator password is reserved for administrative tasks and host-side backups.

Set these values in the `blazor-app` environment:

```yaml
Lore__Database__Username: hiileikehome_app
Lore__Database__Password: ${HIILEIKE_HOME_DB_PASSWORD:?Set the Home database password}
```

The defaults are host `postgresql`, port `5432`, database `hiileikehome_db`, and
username `hiileike`. Optional overrides are `Lore__Database__Host`,
`Lore__Database__Port`, `Lore__Database__Name`, and `Lore__Database__Username`.
Alternatively, supply the full connection string as `ConnectionStrings__Lore`.
Password values are passed through a connection string builder, so punctuation
in a password does not become connection string syntax.

The first database operation applies any pending embedded, versioned SQL migrations.
It creates only objects inside `lore`. A configured database failure is surfaced
to the editor. File storage is used when no database setting is supplied, for
local development. Switching storage backends does not import their data.

Migration 003 associates existing entries and drafts with the catalog shown
under Demons Arcade. It leaves the revision snapshots, picture keys, and
entry IDs in place. The file backend reads older entry and draft JSON in
place and resolves their original categories the same way.

## Upgrade and rollback

Before starting the new image, retain the current image tag or digest and
take a [backup](#backups) with the old app stopped. Save the completed backup
directory separately from scheduled retention. The dump and picture archive
must be from the same backup. Keep this copy even after the upgraded app
starts and scheduled backups begin using the new schema.

Migration 003 runs on first use. The previous image supports schema 002 and
rejects schema 003. To roll back after migration, stop the upgraded app and
take another backup of its database and pictures to retain changes made
since the upgrade. Leave the upgraded database and attachment directory
available for forward recovery.

Restore the **pre-upgrade** dump into a fresh database owned by the app role.
Restore the paired pictures into a fresh attachment directory. For the
existing Docker PostgreSQL setup, set `container`, `role`, `rollback_db`,
`backup`, and `rollback_pictures` to the container, app role, fresh
database, pre-upgrade backup directory, and new host picture directory.

```bash
docker exec -i --user postgres "$container" pg_restore \
  --single-transaction --exit-on-error --no-owner --no-privileges \
  -U "$role" -d "$rollback_db" < "$backup/lore.dump"
mkdir -p "$rollback_pictures"
tar -xf "$backup/pictures.tar" -C "$rollback_pictures"
```

Point the previous image at the restored database and mount the restored
picture directory under its configured `Lore__DataDirectory`. Before
switching traffic, sign in and open an existing bookmark, revision, and
picture. The old app resumes from the pre-upgrade snapshot. Later changes
remain in the upgraded backup for recovery with the newer image.

For a file-backed installation, use a copy of the pre-upgrade Project Notes
data directory with the previous image. Back up the full directory while the
app is stopped, and include the Planner directory if it has a separate path.

## Desktop database access

Applications on the Docker network connect using service names and container
ports. Desktop clients use an SSH tunnel to the server's loopback ports.

| DBeaver setting | Lore |
| --- | --- |
| Main host | localhost |
| Main port | 5434 |
| Database | hiileikehome_db |
| Database username | hiileike (administration) |
| SSH host while at home | 192.168.1.9 |
| SSH port | 22 |
| SSH username | hiileike |

The main PostgreSQL service publishes `127.0.0.1:5434:5432`. Port `5432` on the server's LAN address belongs to a separate PostgreSQL installation. Access away from home requires a VPN or a separately configured remote SSH endpoint.

## Tables and relationships

```mermaid
erDiagram
    entries ||--|{ entry_revisions : versions
    entries ||--o{ entry_links : endpoint_a
    entries ||--o{ entry_links : endpoint_b
    entries ||--o{ entry_tags : tagged
    tags ||--o{ entry_tags : used
    entries ||--o{ pictures : owns
    entry_revisions ||--o{ revision_pictures : displays
    pictures ||--o{ revision_pictures : appears_in
    entries o|--o| drafts : edited
```

- `entries` holds the current searchable fields, project catalog ID, and
  revision number. The optional legacy kind identifies original categories.
  Statuses are Idea 0, Planned 1, In progress 2, and Implemented 3.
- `note_categories` stores each project's categories. Revisions keep the
  category name recorded when the note was saved. Deleted category records
  resolve existing note, draft, and bookmark references to their replacement.
- `project_category_imports` maps original category IDs to regular project
  categories so existing references still resolve.
- `entry_links` stores each reciprocal connection once, with the smaller UUID first.
- `tags` has a case-insensitive unique name. `entry_tags` preserves display order.
- `entry_revisions.snapshot` holds the complete historical entry as JSONB,
  including historical tags, picture names, and the names of linked entries.
  Those historical names remain available after a linked entry is renamed or deleted.
- `pictures` stores file metadata. Its `storage_key` is relative to the
  `pictures` subfolder of `Lore__DataDirectory`.
- `revision_pictures` records which pictures appeared in each revision, in order.
  Removing a picture from the current entry retains it for historical revisions.
- `drafts` has one editing slot per entry per project and one new-entry slot
  per project. The new-entry slot has a null `entry_id`. Draft stamps prevent
  one editor from silently overwriting another editor's draft.
- `schema_migrations` records the installed schema version.

Deleting an entry cascades through its revisions, links, tag assignments, picture
metadata, and draft. The application then removes its picture files. Tag names
remain available in the database.

Catalog operations use a PostgreSQL transaction and a Lore-specific advisory lock.
That keeps both endpoints of a link, their histories, and their picture references
consistent across application processes. The backup script uses the same lock.

The executable table definitions are in [001_initial.sql](001_initial.sql).

## Backups

The supplied `backup.sh` backs up this schema and its pictures. The same dump
includes the Planner schema when it exists in the same database. It can be run
manually after database deployment, for example:

```bash
bash backup.sh /mnt/storage/backups/hiileikehome
```

It holds the Lore advisory lock while dumping `lore` and archiving the picture
folder. Lore operations wait until the backup finishes. Existing application
services and other database schemas remain online.

The included user service and timer run the installed script at 03:00
America/New_York each day, with up to five minutes of random delay. The script
and its companion `prune.py` are installed in `/home/hiileike/homelab/core/lore-backup`.
Scheduled backups go to `/mnt/storage/backups/hiileikehome/lore`. Its logs are available with
`journalctl --user -u hiileike-lore-backup.service`.
The service uses `sg docker` so the job has the account's existing Docker group
access even when the user manager was started before that membership was added.

After a successful backup, retention uses America/New_York dates and weeks
starting Monday. It keeps the latest backup for each day of the current week,
the latest backup for each earlier week of the current calendar year, and the
latest backup for each quarter of earlier years. Future-dated backups are kept.
Quarterly backups remain until a different retention policy is chosen.

Pruning requires a completed Lore backup manifest and the exact expected files.
Incomplete backups and other folders are left for manual review. Preview the
decisions with `python3 prune.py /mnt/storage/backups/hiileikehome/lore`.
Add `--apply` to perform the removals.

Each successful directory contains `lore.dump`, `pictures.tar`, and `manifest.json`. Restore the
dump into an empty database whose `lore` schema belongs to the application role.
If the dump contains Planner, ensure `planner` also belongs to the application role.
Use `pg_restore --no-owner --no-privileges` as that role. Extract `pictures.tar`
into the attachment directory's `pictures` subfolder while Lore is offline.

The dump contains schema creation. When restoring into an already created
schema, use a restore list that excludes its SCHEMA item.
Test restoration in a separate empty database before replacing live data.

Keep a second copy of the backup directory on independent storage. A backup on
the same DAS does not cover loss of that DAS.
