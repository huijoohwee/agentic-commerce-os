# Production dependency security

The release lockfile pins `qs` 6.16.3 and `sharp` 0.35.6 through root overrides.
These patched dependencies remove the reported request-parser and image-library
advisories inherited through Wrangler and the Workers test runtime. The supported
Wrangler and Workers test versions remain pinned in `package.json`.

The 2026-10-05 runtime-readiness correction also locks compatible `fast-uri` 3.1.8,
`hono` 4.13.13 and `ip-address` 10.7.3. A clean installation followed by
`npm audit --omit=dev --json` reported zero production advisories for that lockfile.
No new dependency, override or always-loaded module is introduced. These are
source corrections until the exact lockfile reaches its protected runtime release.

The subsequent advisory refresh added the compatible development-only `undici`
patch through a root override. Keep the supported Wrangler and Workers test
versions unchanged. This two-file dependency correction is bounded to 5kB and ten
active minutes; retain the current audit observation and affected Worker checks.

The 2026-12-30 refresh cleared 21 reported advisories. It moves `zod` to 4.6.7 and
`vitest` to 4.1.12, sets the root overrides for `undici` 7.30.5 and `ws` 8.23.4, and
makes the Workers test runtime use Commerce's own `zod`. Other packages move only
within the ranges their dependents allow. The Wrangler, Workers test, Sandbox and
Rolldown pins are unchanged, and every new version was at least a week old.

npm 10.9.8 stops with `Cannot read properties of null (reading 'edgesOut')` when
`vitest` moves. Resolve that one step with `--package-lock-only --legacy-peer-deps`,
then run a normal `npm install --package-lock-only` so npm checks the result.

Validate with `npm ci --ignore-scripts`, `npm audit`, the Worker tests, and the
production bundle check. Audit status is an observation of the current advisory
database; it does not replace protected integration or runtime release evidence.
