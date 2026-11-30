# agentic-msme-mcp

Read dated reference snapshots on your device. The executable supports a single JSON result on stdout or three read-only MCP tools over stdio. The default catalog is empty.

## Try the packed executable

From the Commerce checkout, run `npm pack --offline ./packages/agentic-msme-mcp` after installing the repository's locked build dependencies. Put the resulting tarball in an empty directory. With Node 22.22 or later, run:

```sh
npx --offline -y --package=./agentic-msme-mcp-0.2.0.tgz agentic-msme-mcp read --demo
```

The demonstration returns one fictional record with its publisher, licence, as-of date and answer digest. The output carries `demonstration.synthetic: true` and uses the bundled fixture clock. Replace `read --demo` with `--version` to inspect the source commit and reader content revision.

## Call one tool or connect an MCP client

The executable accepts `read [TOOL JSON]` or `serve`. Use `serve --demo` as the arguments after the executable in an MCP client's stdio configuration. The three tool names are:

- `reference.sources.list` with `{}`
- `reference.source.describe` with `{"sourceId":"XA/financial-reference"}`
- `reference.records.find` with `{"sourceId":"XA/financial-reference","key":"F1"}`

Use `--demo` to admit the synthetic pack. For operator-reviewed local snapshots, pass `--pack FILE` once per file and set `REFERENCE_REVIEW_AGE_MS` to the approved licence review age limit in milliseconds. Each pack contains `descriptor` and `snapshotText`. Pack mode uses the device clock. The executable rejects a combination of `--demo` and `--pack`.

## Try one HTTP request

From the Commerce checkout, start `npm run dev -- --reference-demo` and set `PORT` to the loopback port shown at startup:

```sh
curl -fsS --json '{"tool":"reference.records.find","arguments":{"sourceId":"XA/financial-reference","key":"F1"}}' \
  "http://127.0.0.1:${PORT}/agentic-commerce-os/services/sme-business-pack/api"
```

The HTTP demo uses the same fixture clock and returns the same answer digest as the executable. The public service follows its own release process.
