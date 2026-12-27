# agentic-msme-mcp

Read dated reference snapshots and evaluate deterministic financing scenarios on your device with zero runtime dependencies, zero external network calls, and `$0` cost. The executable supports one-shot CLI reads on stdout, MCP `stdio`, and loopback stateless Streamable HTTP (`POST /mcp` + `GET /healthz`). The default reference catalog is empty.

## Try the packed executable

From the Commerce checkout, run `npm pack --offline ./packages/agentic-msme-mcp` after installing the repository's locked build dependencies. Put the resulting tarball in an empty directory. With Node 22.22 or later, run:

```sh
npx --offline -y --package=./agentic-msme-mcp-0.2.0.tgz agentic-msme-mcp read --demo
```

The demonstration returns one fictional record with its publisher, licence, as-of date, and answer digest (`demonstration.synthetic: true`, fixed fixture clock). Replace `read --demo` with `--version` to inspect the source commit and reader content revision.

## Tools and `--profile` filtering

Every tool is strictly read-only (`readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false`). Select a subset via `--profile all|reference|finance` (or `MSME_MCP_PROFILE`):

- `reference.sources.list` (`{}`) — list admitted reference sources and dates without opening snapshot rows
- `reference.source.describe` (`{"sourceId":"XA/financial-reference"}`) — inspect fields, units, licence, limits, and snapshot pin
- `reference.records.find` (`{"sourceId":"XA/financial-reference","key":"F1"}`) — read dated rows with provenance and `answerDigest`
- `finance.repayment.scenario` (`{"principal":120000,"annualRatePercent":4.5,"termMonths":60,"monthlyNetOperatingCashflow":4500}`) — compute deterministic fixed-payment amortisation, `+100/+200/+300 bps` rate-stress deltas, DSCR, cashflow headroom, and an explicit non-advice caveat

Without either option the catalog is empty and a lookup returns `UNKNOWN`; the repayment tool still works. Use `--demo` to try the synthetic pack. Its records are fictional, so never leave it on in a host that answers real questions. For operator-reviewed local snapshots, pass `--pack FILE` once per file and set `REFERENCE_REVIEW_AGE_MS` to the approved licence review age limit in milliseconds. The executable rejects combining `--demo` and `--pack`.

## Serve over MCP `stdio` or loopback Streamable HTTP

- **Stdio (default):** `agentic-msme-mcp serve [--demo | --pack FILE] [--profile all|reference|finance]`
- **Loopback Streamable HTTP:** `agentic-msme-mcp serve --http --host 127.0.0.1 --port 3000`, with the same options
  - `POST /mcp`: stateless JSON-RPC 2.0 (`2026-07-28` `_meta` + `2025-11-25` `initialize`, `<= 256 KiB` body cap, `Origin`/Host rebinding guard, strict security headers)
  - `GET /mcp` and `DELETE /mcp`: `405 Method Not Allowed` (`Allow: POST, OPTIONS`)
  - `GET /healthz`: `200 OK` server health, version, profile, and tool/resource/prompt counts

## Try one local-first service HTTP request

From the Commerce checkout, start `npm run dev -- --reference-demo` and set `PORT` to the loopback port shown at startup:

```sh
curl -fsS --json '{"tool":"reference.records.find","arguments":{"sourceId":"XA/financial-reference","key":"F1"}}' \
  "http://127.0.0.1:${PORT}/agentic-commerce-os/services/sme-business-pack/api"
```

The HTTP demo uses the same fixture clock and returns the same answer digest as the executable.
