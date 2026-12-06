#!/bin/sh
# Installed on the NAS and used as a forced SSH command for the GitHub Actions key.
# No arbitrary command or archive is accepted: only the full SHA of a published CI image.
set -eu

DIR=/share/CACHEDEV1_DATA/project-achievers
DOCKER=/share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker
COMMIT=${1:-${SSH_ORIGINAL_COMMAND:-}}
case "$COMMIT" in
  ''|*[!0-9a-f]*) echo 'Expected a full commit SHA.' >&2; exit 2 ;;
esac
if [ ${#COMMIT} -ne 40 ]; then
  echo 'Expected a full commit SHA.' >&2
  exit 2
fi

cd "$DIR"
LOCK=$DIR/.deploy-lock
if ! mkdir "$LOCK" 2>/dev/null; then
  echo 'Another deployment is running; retry after it finishes.' >&2
  exit 75
fi
STATE_TMP=$DIR/.deployed-image.incoming
trap 'rm -f "$STATE_TMP"; rmdir "$LOCK"' EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM
export HOME=/share/homes/BasicRem
export DOCKER_CONFIG=$DIR/.docker
export SITE_IMAGE=ghcr.io/achievers-games/projectachievers:$COMMIT

compose() {
  "$DOCKER" compose -p project-achievers -f "$DIR/docker-compose.nas.yml" "$@"
}

echo "Downloading image for $COMMIT"
compose pull -q site

# Stop the old poller only once the requested image is available. Disabling its restart
# policy also prevents it from coming back after a NAS reboot during the migration.
POLLER=project-achievers-deployer-1
if "$DOCKER" container inspect "$POLLER" >/dev/null 2>&1; then
  "$DOCKER" update --restart=no "$POLLER" >/dev/null
  "$DOCKER" stop "$POLLER" >/dev/null
fi

# Do not recreate the tunnel carrying this SSH connection, the database or backups.
compose up -d --no-deps --no-build --pull never --wait --wait-timeout 240 site
VERSION=$(compose exec -T site printenv APP_VERSION | tr -d '\r\n')
if [ "$VERSION" != "$COMMIT" ]; then
  echo 'The running image does not match the requested commit.' >&2
  exit 1
fi
compose exec -T site node --input-type=module - https://achievers.games "$COMMIT" 120 < "$DIR/scripts/smoke.mjs"
# The former root-owned poller created this file. Replace it atomically through
# the writable parent directory instead of trying to truncate the old file.
printf '%s\n' "$SITE_IMAGE" > "$STATE_TMP"
mv -f "$STATE_TMP" "$DIR/.deployed-image"
if "$DOCKER" container inspect "$POLLER" >/dev/null 2>&1; then
  "$DOCKER" rm "$POLLER" >/dev/null
fi
echo "Live: $COMMIT (registry polling disabled)"
