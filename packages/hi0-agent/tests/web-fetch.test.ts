import assert from 'node:assert/strict';
import test from 'node:test';
import {
  htmlToMarkdown,
  isPrivateOrBlockedIp,
  validatePublicUrl,
  webFetch,
  type DnsLookupFn,
} from '../src/index.js';

test('isPrivateOrBlockedIp blocks loopback, RFC1918, link-local/metadata, CGNAT, ULA IPv6, unspecified, and IPv4-mapped IPv6', () => {
  const blocked = [
    '127.0.0.1',
    '127.255.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '100.127.255.254',
    '0.0.0.0',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'fe80::1%en0',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrBlockedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowed = ['93.184.216.34', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111'];
  for (const ip of allowed) {
    assert.equal(isPrivateOrBlockedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test('validatePublicUrl rejects non-http protocols, local hostnames, and private DNS records', async () => {
  await assert.rejects(() => validatePublicUrl('file:///etc/passwd'));
  await assert.rejects(() => validatePublicUrl('javascript:alert(1)'));
  await assert.rejects(() => validatePublicUrl('http://localhost:8080/status'));
  await assert.rejects(() => validatePublicUrl('http://127.0.0.1:17700/api/status'));
  await assert.rejects(() => validatePublicUrl('http://[::1]/'));

  const evilLookup: DnsLookupFn = async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '169.254.169.254', family: 4 },
  ];
  await assert.rejects(() => validatePublicUrl('https://rebind.example.com/meta', evilLookup), /Blocked/);
});

test('webFetch handles manual redirects with SSRF re-validation, HTML->Markdown, size limit, and truncation', async () => {
  const publicLookup: DnsLookupFn = async (hostname) => {
    if (hostname === 'internal.example') {
      return [{ address: '192.168.1.50', family: 4 }];
    }
    return [{ address: '93.184.216.34', family: 4 }];
  };

  // 1. Redirect into private IP must be blocked
  const ssrfRedirect = await webFetch(
    { url: 'https://public.example/start' },
    {
      lookup: publicLookup,
      fetchFn: (async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'http://internal.example/secret' },
        })) as typeof fetch,
    },
  );
  assert.equal(ssrfRedirect.ok, false);
  assert.match(ssrfRedirect.error, /Blocked/);

  // 2. Too many redirects (> 5 hops) rejected
  const tooManyRedirects = await webFetch(
    { url: 'https://public.example/hop0' },
    {
      lookup: publicLookup,
      fetchFn: (async (url) =>
        new Response(null, {
          status: 302,
          headers: { location: `${String(url)}x` },
        })) as typeof fetch,
    },
  );
  assert.equal(tooManyRedirects.ok, false);
  assert.match(tooManyRedirects.error, /Too many redirects/);

  // 3. Successful redirect + HTML->Markdown extraction + truncation
  let callCount = 0;
  const html = [
    '<!doctype html><html><head><title>Docs &amp; Guide</title>',
    '<style>body{color:red}</style><script>alert("xss")</script></head>',
    '<body><h1>Welcome</h1><p>Read the <a href="/start">Quick Start</a>.</p>',
    '<p>This paragraph adds enough text so that maxChars truncation is cleanly exercised in the unit test.</p>',
    '<ul><li>Fast</li><li>Safe</li></ul></body></html>',
  ].join('');
  const okRes = await webFetch(
    { url: 'https://public.example/old', maxChars: 120 },
    {
      lookup: publicLookup,
      fetchFn: (async (url) => {
        callCount += 1;
        if (String(url).endsWith('/old')) {
          return new Response(null, {
            status: 301,
            headers: { location: 'https://public.example/docs' },
          });
        }
        return new Response(html, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }) as typeof fetch,
    },
  );
  assert.equal(callCount, 2);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.url, 'https://public.example/docs');
    assert.equal(okRes.title, 'Docs & Guide');
    assert.ok(!okRes.content.includes('xss'));
    assert.ok(!okRes.content.includes('color:red'));
    assert.ok(okRes.content.includes('[Quick Start](https://public.example/start)'));
    assert.equal(okRes.truncated, true);
    assert.ok(okRes.content.endsWith('[truncated]'));
  }

  // 4. Max body size enforcement
  const oversized = await webFetch(
    { url: 'https://public.example/big' },
    {
      lookup: publicLookup,
      maxBytes: 100,
      fetchFn: (async () =>
        new Response('x'.repeat(250), {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        })) as typeof fetch,
    },
  );
  assert.equal(oversized.ok, false);
  assert.match(oversized.error, /exceeds maximum/);
});

test('htmlToMarkdown strips scripts/styles and formats headings, links, and lists', () => {
  const { title, markdown } = htmlToMarkdown(
    '<html><head><title>Test Page</title></head><body><script>bad()</script><h2>Section</h2><p>Hello <a href="https://example.com">World</a></p></body></html>',
    'https://example.com/page',
  );
  assert.equal(title, 'Test Page');
  assert.ok(markdown.includes('# Test Page'));
  assert.ok(markdown.includes('## Section'));
  assert.ok(markdown.includes('[World](https://example.com/)'));
  assert.ok(!markdown.includes('bad()'));
});
