#!/bin/sh
# Stands in for `docker` in the check container, which has no access to Docker. One database
# test calls `docker exec -i supabase_db_luma-price psql ...`; this sends the same SQL to the
# runner's own test database over the network. Everything else is refused.
if [ "$1 $2 $3 $4" = "exec -i supabase_db_luma-price psql" ] && [ -n "${LUMA_TEST_DB_HOST:-}" ]; then
  shift 4
  PGPASSWORD=postgres exec psql -h "$LUMA_TEST_DB_HOST" "$@"
fi
echo "docker isn't available here, only psql on the test database" >&2
exit 1
