#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to the PostgreSQL connection string}"
mkdir -p backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
output="backups/workshop-${stamp}.dump"
pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" > "$output"
echo "Backup written to $output"
