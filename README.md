# Hiileike Home
This website links myself to my other homelab hosted sites.

## Deploy a release

Run **Publish Hiileike Home release** on `master` in GitHub Actions. The job summary gives the published `ghcr.io/ddwalters/hiileike-home@sha256:…` reference.

On the server, save the current `blazor-app` image reference from `~/homelab/core/docker-compose.override.yml` as the rollback target, then update its `image` value to the new reference. Watchtower is configured to exclude this service.

```sh
cd ~/homelab/core
docker compose pull blazor-app
docker compose up -d --no-deps --pull never blazor-app
```

Verify the homepage, sign-in, and Analytics. To roll back, restore the previous image reference and rerun the same commands. If a release changes the database schema, follow the [database upgrade and rollback procedure](Lore/Database/README.md#upgrade-and-rollback).

-- Occasionally, when I'm not home some commits are made remotely with AI, if so I review them/ fix stuff when I'm back on my desk.
