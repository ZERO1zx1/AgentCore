# Example backend (`examples/backend/`)

Reference credit-accounting proxies for integrating AgentCore-style usage into an app.

- `fastapi/` — FastAPI proxy: `POST /api/agent/request`.
- `express/` — Express proxy: `POST /api/agent/request`.

These are minimal demos, not a production billing system. They keep monetary
values in decimal form (`Decimal` in FastAPI and fixed-point `BigInt` in
Express). If a provider succeeds but the project balance cannot cover its final
cost, the request returns `402` and writes the unpaid usage to a separate
`usage_reconciliation` table with status `pending`; the demo leaves that row
for manual follow-up instead of performing automated settlement.
