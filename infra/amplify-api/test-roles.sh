#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
{ for file in migrations/*.sql; do printf '\\echo %s\n' "$file"; done
  while IFS= read -r line; do
    case "$line" in
      '\i migrations/'*) cat "${line:3}" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done <infra/amplify-api/test-roles.sql
} | docker compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres
