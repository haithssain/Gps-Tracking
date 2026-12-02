#!/bin/bash
set -euo pipefail

: "${GPS_APP_PASSWORD:?GPS_APP_PASSWORD is required}"

psql \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=app_password="$GPS_APP_PASSWORD" <<'SQL'
CREATE ROLE gps_app LOGIN PASSWORD :'app_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT CONNECT ON DATABASE gps_tracking TO gps_app;
GRANT USAGE ON SCHEMA public TO gps_app;
SQL
