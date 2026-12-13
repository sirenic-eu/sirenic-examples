# The same call, at two URLs

Your code already calls the Pappers API v2 over HTTP? Sirenic answers under `/compat/pappers/v2/` with the same paths and
the same parameter and field names, for the company profile, the search and the suggestions. Change the base URL and the
key; for the paths served, the parameter and field names your code sends and reads stay the same.

| Compatible path | Sirenic route that answers |
| --- | --- |
| `/compat/pappers/v2/entreprise?siren=…` | `/v1/entreprise/{siren}` |
| `/compat/pappers/v2/entreprise?siren=…&blocs=…` | `/v1/entreprise/{siren}/dossier` |
| `/compat/pappers/v2/recherche?q=…` | `/v1/recherche` |
| `/compat/pappers/v2/recherche?code_naf=…` | `/v1/prospection` |
| `/compat/pappers/v2/suggestions?q=…` | `/v1/suggestions` (free) |

Each call is billed at the price of the Sirenic route that answers it
([prices](https://api.sirenic.eu/en/offres?utm_source=vitrine&utm_campaign=compat-pappers)). Any other path under the
prefix answers `route_non_couverte`, without payment, and names the paths served.

- [`same-call-two-urls.sh`](same-call-two-urls.sh): the free suggestions, then the profile with your key (`SIRENIC_KEY`),
  or its x402 quote without one.
- [`entreprise-552032534.json`](entreprise-552032534.json): a real response of the profile, called once on 2026-12-13
  with a test key, trimmed by removal (one item per array, no natural person), never rewritten.

What the response keeps from Sirenic: `citation` as its first key, `provenance`, `champs_non_servis` (each field not
served, with its reason, never an empty or `null` value) and `routes_sirenic` (the Sirenic route that serves it
elsewhere). A client that rejects unknown keys must ignore them. Paid responses are Ed25519-signed and carry a
verification number.

Before you switch, read what Pappers does better and what the compatible interface does not serve:
[migration page](https://api.sirenic.eu/en/compare/using-pappers-api-change-url-key?utm_source=vitrine&utm_campaign=compat-pappers).
The OpenAPI description of these paths is served on its own, free and without a key:
[`/openapi-compat-pappers.json`](https://api.sirenic.eu/openapi-compat-pappers.json).

Pappers is a trademark of its owner, not affiliated with Sirenic.
