#!/usr/bin/env bash
# Already calling the Pappers API v2 over HTTP? The same call, at two URLs.
#
# Sirenic answers under /compat/pappers/v2/ with the same paths and the same parameter and field names for three routes:
# the company profile (/entreprise), the search (/recherche) and the suggestions (/suggestions), each billed at the price
# of the Sirenic route that answers it. Pappers is a trademark of its owner, not affiliated with Sirenic.
#
#   Your code today : https://api.pappers.fr/v2/entreprise?siren=552032534              header api-key: <Pappers key>
#   One line changes: https://api.sirenic.eu/compat/pappers/v2/entreprise?siren=552032534  header api-key: <Sirenic key>
#
# The key goes in the api-key header (or X-Api-Key), never in the URL: an api_token parameter is refused before any payment.
# Without a key, the same URL answers with an x402 quote (HTTP 402) that an x402 client pays and replays.
# A field Sirenic does not serve is never sent empty or null: it is left out and named in champs_non_servis, with its reason.
# A real, trimmed response is next to this script: entreprise-552032534.json.
set -euo pipefail
URL="${SIRENIC_URL:-https://api.sirenic.eu}"
SIREN="${1:-552032534}"

echo "-> GET $URL/compat/pappers/v2/suggestions?q=danone (free, no key)"
suggestions=$(curl -s "$URL/compat/pappers/v2/suggestions?q=danone")
printf '%s\n' "${suggestions:0:400}"

if [ -n "${SIRENIC_KEY:-}" ]; then
  echo "-> GET $URL/compat/pappers/v2/entreprise?siren=$SIREN with your Sirenic key (header api-key)"
  curl -s "$URL/compat/pappers/v2/entreprise?siren=$SIREN" -H "api-key: $SIRENIC_KEY" -H "Accept: application/json" \
    | python3 -c "import json, sys; d = json.load(sys.stdin); print(json.dumps({k: d[k] for k in ('citation', 'siren', 'denomination', 'siege', 'champs_non_servis', 'routes_sirenic') if k in d}, indent=2, ensure_ascii=False))"
else
  echo "-> GET $URL/compat/pappers/v2/entreprise?siren=$SIREN without a key: an x402 quote (set SIRENIC_KEY to call with your key)"
  curl -s -o /dev/null -w "HTTP %{http_code}\n" "$URL/compat/pappers/v2/entreprise?siren=$SIREN" -H "Accept: application/json"
fi
