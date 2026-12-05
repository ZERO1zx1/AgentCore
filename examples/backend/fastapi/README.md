# FastAPI example (`examples/backend/fastapi/`)

A FastAPI usage proxy: `POST /api/agent/request`.

```bash
pip install fastapi uvicorn httpx
uvicorn usage_proxy:app --reload --port 8000
```

- `usage_proxy.py` — checks balance with `Decimal`, forwards to provider, and
  records settled usage. Successful provider usage that cannot be charged is
  saved in `usage_reconciliation` for follow-up.
