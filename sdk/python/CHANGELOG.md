# Changelog

## 0.3.1 (December 2026)

- LangChain and CrewAI tool descriptions: the prices served since 2 December 2026, company profile $0.01 (was
  $0.005) and KYB file $0.90 (was $0.15). An agent that budgets from the descriptions was told too little; the
  payment itself always followed the quote and your cap.
- README: the CrewAI example shows the default cap (1.0), the former 0.25 is now below the price of the KYB
  file; the MCP tool count measured on 2026-12-22 (121).
- Recorded prices of the tests read again on the served OpenAPI document.

## 0.3.0 (2026-11-22, on PyPI)

- Built on [`sirenic`](https://pypi.org/project/sirenic/) 0.1 (new dependency `sirenic>=0.1,<0.2`): the HTTP
  calls, the x402 payment and the errors now come from the Python client of the API.
- API key rail: `SirenicClient(api_key=...)`, or the `SIRENIC_API_KEY` environment variable when no wallet is
  given; calls are paid with prepaid credits, under a per-call cap `max_credits` (default 1.0, in credits): the
  price is read in the free quote of the same request, and a call above the cap is not made (the tool returns
  `price_cap_exceeded: true`, the price and the quote). `max_credits=None` removes the cap.
- A quote above `max_price_usd` now returns the quote with `price_cap_exceeded: true` (it was a
  `payment_refused_or_network` error); errors carry the service's `code`.
- The wallet pays in USDC or EURC on Base; a quote in no such asset returns the quote with
  `unsupported_asset: true` and the offered `assets`, nothing signed.
- The `pay` extra is now `sirenic[pay]` (same official `x402` package), with `x402` 2.20 or later: 2.16 to
  2.19, allowed by 0.1.0, cannot build a payment. `pip install -U "sirenic-agents[pay]"` upgrades it.
- Search tool description: price corrected to $0.002, the price served for `GET /v1/recherche`.
- README: the API key rail, the MCP tool count measured on 2026-10-05 (109), tagged links.
- Tests of the tool construction on the key, wallet and quote-only rails, without network.
- The stale `sirenic_agents.egg-info` and a compiled cache are no longer in the repository.

## 0.2.0 (never published)

- Licences tool, invoicing checks for France, Belgium and Poland, watchlists of 30, 90 or 365 days.

## 0.1.0 (2026-07-23, on PyPI)

- LangChain and CrewAI tools with x402 auto-payment and a hard price cap.
