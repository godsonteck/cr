import test from 'node:test';
import assert from 'node:assert/strict';

const { sanitizeRichHtml } = await import('../server-api/_sanitize.js');

test('sanitizeRichHtml keeps the supported formatting subset', () => {
  const input = '<p>Hello <strong>world</strong></p><ul><li>One</li></ul><h2>Title</h2>';
  assert.equal(sanitizeRichHtml(input), input);
});

test('sanitizeRichHtml strips scripts, event handlers and dangerous elements', () => {
  const input = [
    '<p onclick="alert(1)">Safe</p>',
    '<script>alert(2)</script>',
    '<img src=x onerror="alert(3)">',
    '<svg onload="alert(4)"><circle /></svg>',
    '<a href="javascript:alert(5)">bad link</a>',
    '<a href="https://example.com" onmouseover="alert(6)">good link</a>',
    '<iframe src="https://evil.example"></iframe>',
  ].join('');
  const output = sanitizeRichHtml(input);
  assert.ok(output.includes('<p>Safe</p>'));
  assert.ok(!/script|onclick|onerror|onload|onmouseover|javascript:|iframe|svg|img/i.test(output));
  assert.ok(output.includes('href="https://example.com"'));
  assert.ok(output.includes('rel="noopener noreferrer nofollow"'));
  assert.ok(output.includes('bad link'));
  assert.ok(output.includes('good link'));
});

test('sanitizeRichHtml handles non-string and nested payloads safely', () => {
  assert.equal(sanitizeRichHtml(null), '');
  assert.equal(sanitizeRichHtml(undefined), '');
  assert.equal(sanitizeRichHtml(123), '');
  const nested = '<scr<script>ipt>alert(1)</script>ipt><p>ok</p>';
  const output = sanitizeRichHtml(nested);
  assert.ok(!/<script/i.test(output));
  assert.ok(output.includes('<p>ok</p>'));
});

test('sensitive setting key patterns catch secrets but not shipping settings', () => {
  const sensitive = /(?:secret|private|token|password|credential|api[_-]?key|apikey)/i;
  const pin = /(?:^|[_-]|[a-z0-9])[Pp]in(?:$|[_-]|[A-Z])/;
  const isSensitive = (key: string) => sensitive.test(key) || pin.test(key);

  for (const key of ['standardShippingFee', 'productShippingMessage', 'expressShippingFee', 'storeEmail', 'whatsappNumber']) {
    assert.equal(isSensitive(key), false, `${key} should stay public`);
  }
  for (const key of ['adminPin', 'pin', 'admin_pin', 'paymentApiKey', 'resendToken', 'googleClientSecret', 'smtpPassword']) {
    assert.equal(isSensitive(key), true, `${key} should be protected`);
  }
});
