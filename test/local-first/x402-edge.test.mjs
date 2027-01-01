import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url), toolRequire = createRequire(require.resolve('wrangler/package.json'));
const { build } = toolRequire('esbuild'), { Miniflare, convertV4MiniflareOptions } = toolRequire('miniflare');
const root = fileURLToPath(new URL('../../', import.meta.url));

test('the x402 verifier reaches its source on the Worker runtime and refuses redirects', async () => {
  const source = `import { createX402VerifierGateway } from './src/domain/x402-qualification-and-gateway.ts';
export default { async fetch(request) {
  const scenario = new URL(request.url).pathname;
  const verifier = createX402VerifierGateway({ mode: 'facilitator', endpoint: 'https://facilitator.example',
    reserve: async effect => ({ effect: scenario === '/replay' ? {} : effect, quotaDenied: true,
      remainingAfterReservation: scenario === '/missing' ? undefined : 0, freeTier: true,
      providerHardCapUsd: scenario === '/paid' ? 1 : 0, reservedCalls: 1,
      expiresAt: scenario === '/unknown' ? undefined : scenario === '/expired' ? 0 : Date.now() + 10000 }) });
  try { return Response.json({ ok: true, value: await verifier.supported() }); }
  catch (error) { return Response.json({ ok: false, code: error.code ?? null, message: error.message }); }
} };`;
  const built = await build({ stdin: { contents: source, resolveDir: root, loader: 'ts' }, bundle: true,
    format: 'esm', write: false, platform: 'browser', target: 'es2022' });
  let redirect = false, hits = 0;
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: built.outputFiles[0].text,
    compatibilityDate: '2026-08-26', compatibilityFlags: ['nodejs_compat'],
    outboundService: async request => {
      hits += 1;
      assert.equal(new URL(request.url).origin, 'https://facilitator.example');
      if (redirect) return Response.redirect('https://untrusted.example.com/receive', 307);
      return Response.json({ kinds: [] });
    } }));
  try {
    for (const path of ['missing', 'expired', 'unknown', 'paid', 'replay']) {
      const refused = await (await mf.dispatchFetch('https://commerce.example/' + path)).json();
      assert.equal(refused.ok, false, path);
      assert.equal(hits, 0);
    }
    const first = await (await mf.dispatchFetch('https://commerce.example/')).json();
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(hits, 1);
    redirect = true;
    const second = await (await mf.dispatchFetch('https://commerce.example/')).json();
    assert.equal(second.ok, false);
    assert.equal(second.code, 'X402_REDIRECT_REFUSED');
    assert.equal(hits, 2);
  } finally {
    await mf.dispose();
  }
});
