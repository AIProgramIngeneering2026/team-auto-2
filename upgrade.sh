set -euo pipefail
url=http://127.0.0.1:18080
auth="Authorization: Bearer ${OPERATOR_TOKEN:-local-test}"
job=$url/jobs/00000000-0000-4000-8000-000000000001
old=$(curl -fsS -H "$auth" "$job")
test "$(curl -s -o /dev/null -w '%{http_code}' -H "$auth" "$job/proposal")" = 404
proposal=$(curl -fsS -X POST -H "$auth" "$job/proposal")
id=$(echo "$proposal" | jq -er '.id')
answer=$(curl -fsS -H "$auth" -d '{"choice":"accept","comment":"Manual check"}' "$url/proposals/$id/decision")
echo "$answer" | jq -e '.decision.choice == "accept" and .decision.decided_at != null'
docker compose restart api
curl --retry 20 --retry-delay 1 --retry-all-errors -fsS "$url/ready"
test "$old" = "$(curl -fsS -H "$auth" "$job")"
test "$answer" = "$(curl -fsS -H "$auth" "$job/proposal")"
echo 'Restart preserved advice, decision, time and original job'
