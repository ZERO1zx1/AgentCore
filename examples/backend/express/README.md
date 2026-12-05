# Express example (`examples/backend/express/`)

A Node/Express usage proxy: `POST /api/agent/request`.

```bash
npm install express node-fetch sqlite3 sqlite
node usage_proxy.js   # PORT=3000
```

- `usage_proxy.js` — checks balance using fixed-point `BigInt`, forwards to the
  provider, and records settled usage. Successful provider usage that cannot be
  charged is saved in `usage_reconciliation` for follow-up.
- `usage_proxy.test.js` — tests.
