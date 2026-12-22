set -euo pipefail
docker compose up --build -d --wait
url=http://127.0.0.1:18080
docker compose exec -T api npm test
before=$(docker compose ps -q api)
curl -fsS "$url/ready"
curl -fsS -H "Authorization: Bearer ${OPERATOR_TOKEN:-local-test}" "$url/jobs/00000000-0000-4000-8000-000000000001"
docker compose stop db
test "$(curl -sS -o /dev/null -w '%{http_code}' "$url/ready")" = 503
curl -fsS "$url/live"
docker compose start db
curl --retry 15 --retry-delay 1 --retry-all-errors -fsS "$url/ready"
test "$before" = "$(docker compose ps -q api)"
if test -f upgrade.sh; then bash upgrade.sh; fi
echo "Service checks passed"
