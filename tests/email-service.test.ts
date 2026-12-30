import assert from 'node:assert/strict';
import { beforeEach, test, type TestContext } from 'node:test';

process.env.JWT_SECRET = 'email-service-test-secret-with-at-least-32-characters';

const {
  absoluteUrl,
  buildUnsubscribeUrl,
  cleanEnv,
  createUnsubscribeToken,
  escapeHtml,
  getEmailConfig,
  normalizeRecipients,
  plainTextToHtml,
  renderEmailLayout,
  sendBatchEmails,
  sendEmail,
  verifyUnsubscribeToken,
} = await import('../server-api/_email.js');

const {
  campaignEmail,
  customerMessageEmail,
  orderReceivedCustomerEmail,
  orderReceivedStoreEmail,
  orderStatusUpdateEmail,
  passwordResetEmail,
  personalizeText,
  welcomeEmail,
} = await import('../server-api/_email-templates.js');

const {
  buildPasswordResetUrl,
  generatePasswordResetToken,
  hashPasswordResetToken,
  PASSWORD_RESET_TTL_MINUTES,
} = await import('../server-api/_password-reset.js');

const {
  computeNextRunAfter,
  computeNextScheduledAt,
  normalizeRecurrence,
} = await import('../server-api/_email-schedule.js');

const EMAIL_ENV_KEYS = [
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'EMAIL_REPLY_TO',
  'STORE_NOTIFICATION_EMAIL',
  'PUBLIC_SITE_URL',
  'APP_URL',
  'VERCEL_URL',
  'EMAIL_UNSUBSCRIBE_SECRET',
  'EMAIL_MONTHLY_SEND_LIMIT',
];

beforeEach(() => {
  for (const key of EMAIL_ENV_KEYS) delete process.env[key];
  process.env.RESEND_API_KEY = 're_test_key_1234567890';
  process.env.EMAIL_FROM = 'CR Cosmetics <orders@example.com>';
  process.env.STORE_NOTIFICATION_EMAIL = 'store@example.com';
  process.env.PUBLIC_SITE_URL = 'https://shop.example.com/';
  process.env.EMAIL_UNSUBSCRIBE_SECRET = 'test-unsubscribe-secret-please-change';
});

type FetchCall = { url: string; init: RequestInit };

function mockFetch(
  t: TestContext,
  handler: (call: FetchCall, index: number) => Response | Promise<Response>,
): FetchCall[] {
  const originalFetch = globalThis.fetch;
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const call = { url, init: (init || {}) as RequestInit };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  return calls;
}

const sampleOrder = {
  id: '11111111-1111-4111-8111-111111111111',
  userId: null,
  orderNumber: 'CR-2042',
  idempotencyKey: 'guest-key-123',
  items: [{
    product: { id: 'p1', name: 'Shea Body Butter', brand: 'CR', price: 120, image: '' },
    quantity: 2,
    selectedOption: 'Large',
  }],
  subtotal: 240,
  shippingFee: 25,
  discount: 0,
  total: 265,
  paymentMethod: 'momo-mtn',
  paymentStatus: 'paid',
  deliveryMethod: 'accra-express',
  status: 'Out for Delivery',
  shippingAddress: {
    fullName: 'Akosua Darko',
    phone: '0240000000',
    email: 'akosua@example.com',
    city: 'Accra',
    area: 'East Legon',
  },
  estimatedDeliveryTime: 'Today, 4pm',
  riderInfo: { riderName: 'Kwame Rider', riderPhone: '0200000000', estimatedArrival: '3:30pm' },
  appliedPromoCode: null,
} as any;

const trackingUrl = 'https://shop.example.com/order-confirmation/11111111-1111-4111-8111-111111111111?guestCheckoutKey=guest-key-123';

test('cleanEnv strips BOM characters, wrapping quotes and whitespace', () => {
  assert.equal(cleanEnv('\uFEFF  "CR Cosmetics <orders@example.com>"  '), 'CR Cosmetics <orders@example.com>');
  assert.equal(cleanEnv('\uFEFFre_abc'), 're_abc');
  assert.equal(cleanEnv(undefined), '');
  assert.equal(cleanEnv(null), '');
});

test('getEmailConfig normalizes BOM-prefixed env values and derives store defaults', () => {
  process.env.RESEND_API_KEY = '\uFEFFre_live_key';
  process.env.EMAIL_FROM = '\uFEFFCR Cosmetics <onboarding@resend.dev>';
  delete process.env.STORE_NOTIFICATION_EMAIL;
  delete process.env.EMAIL_UNSUBSCRIBE_SECRET;

  const config = getEmailConfig();
  assert.equal(config.apiKey, 're_live_key');
  assert.equal(config.from, 'CR Cosmetics <onboarding@resend.dev>');
  assert.equal(config.storeEmail, 'onboarding@resend.dev');
  assert.equal(config.siteUrl, 'https://shop.example.com');
  assert.equal(config.unsubscribeSecret, process.env.JWT_SECRET);
  assert.equal(config.monthlySendLimit, 2500);
  assert.equal(config.configured, true);

  process.env.EMAIL_MONTHLY_SEND_LIMIT = '5000';
  assert.equal(getEmailConfig().monthlySendLimit, 5000);
  process.env.EMAIL_MONTHLY_SEND_LIMIT = 'not-a-number';
  assert.equal(getEmailConfig().monthlySendLimit, 2500);
  process.env.EMAIL_MONTHLY_SEND_LIMIT = '0';
  assert.equal(getEmailConfig().monthlySendLimit, 2500);

  delete process.env.RESEND_API_KEY;
  assert.equal(getEmailConfig().configured, false);
});

test('normalizeRecipients lowercases, deduplicates and drops invalid addresses', () => {
  assert.deepEqual(
    normalizeRecipients(['Customer@Example.com', ' customer@example.com ', 'not-an-email', '', 'second@example.org']),
    ['customer@example.com', 'second@example.org'],
  );
  assert.deepEqual(normalizeRecipients('bad'), []);
  assert.deepEqual(normalizeRecipients(undefined), []);
});

test('sendEmail skips cleanly when Resend is not configured', async t => {
  delete process.env.RESEND_API_KEY;
  const calls = mockFetch(t, () => {
    throw new Error('fetch should not be called when email is not configured');
  });
  const result = await sendEmail({ to: 'customer@example.com', subject: 'Hello', html: '<p>Hello</p>' });
  assert.deepEqual(result, {
    ok: false,
    skipped: true,
    error: 'Email service is not configured. Set RESEND_API_KEY and EMAIL_FROM.',
  });
  assert.equal(calls.length, 0);
});

test('sendEmail posts a Resend payload with cleaned sender and returns the message id', async t => {
  process.env.EMAIL_FROM = '\uFEFF"CR Cosmetics <orders@example.com>"';
  const calls = mockFetch(t, () => new Response(JSON.stringify({ id: 'email_123' }), { status: 200 }));

  const result = await sendEmail({
    to: ['Customer@Example.com', 'customer@example.com', 'not-an-email'],
    subject: '  Order received  ',
    html: '<p>Hello</p>',
    replyTo: 'support@example.com',
    tags: [{ name: 'kind', value: 'order' }],
    headers: { 'X-Entity-Ref-ID': 'abc' },
    idempotencyKey: 'order-123',
  });

  assert.deepEqual(result, { ok: true, id: 'email_123' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.method, 'POST');

  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer re_test_key_1234567890');
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers['Idempotency-Key'], 'order-123');

  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.from, 'CR Cosmetics <orders@example.com>');
  assert.deepEqual(body.to, ['customer@example.com']);
  assert.equal(body.subject, 'Order received');
  assert.equal(body.html, '<p>Hello</p>');
  assert.equal(body.reply_to, 'support@example.com');
  assert.deepEqual(body.tags, [{ name: 'kind', value: 'order' }]);
  assert.deepEqual(body.headers, { 'X-Entity-Ref-ID': 'abc' });
});

test('sendEmail surfaces Resend errors and network failures without throwing', async t => {
  mockFetch(t, () => new Response(JSON.stringify({
    statusCode: 401,
    name: 'restricted_api_key',
    message: 'This API key is restricted to only send emails',
  }), { status: 401 }));

  const rejected = await sendEmail({ to: 'customer@example.com', subject: 'Hello', text: 'Hello' });
  assert.deepEqual(rejected, { ok: false, error: 'This API key is restricted to only send emails' });

  mockFetch(t, () => { throw new Error('getaddrinfo ENOTFOUND api.resend.com'); });
  const offline = await sendEmail({ to: 'customer@example.com', subject: 'Hello', text: 'Hello' });
  assert.equal(offline.ok, false);
  assert.match(offline.error || '', /Could not reach Resend/);
});

test('sendEmail rejects invalid recipients, missing subjects and missing content before calling Resend', async t => {
  const calls = mockFetch(t, () => new Response('{}', { status: 200 }));

  const invalidTo = await sendEmail({ to: 'not-an-email', subject: 'Hi', text: 'Hi' });
  const noSubject = await sendEmail({ to: 'customer@example.com', subject: '   ', text: 'Hi' });
  const noContent = await sendEmail({ to: 'customer@example.com', subject: 'Hi' });

  for (const result of [invalidTo, noSubject, noContent]) {
    assert.equal(result.ok, false);
    assert.equal(result.skipped, true);
  }
  assert.equal(calls.length, 0);
});

test('sendBatchEmails chunks recipients into batches of 100 and preserves result order', async t => {
  const messages = Array.from({ length: 203 }, (_, index) => ({
    to: `user${index}@example.com`,
    subject: `Update ${index}`,
    text: `Body ${index}`,
  }));
  // Insert two invalid entries in the middle of the list; they must be skipped
  // without blocking the valid messages around them.
  messages[5] = { to: 'not-an-email', subject: 'Broken', text: 'Body' };
  messages[150] = { to: 'user150@example.com', subject: '   ', text: 'Body' };

  const calls = mockFetch(t, (call) => {
    const requestBody = JSON.parse(String(call.init.body));
    assert.ok(Array.isArray(requestBody));
    return new Response(JSON.stringify({
      data: requestBody.map((message: any) => ({ id: `resend-${message.to[0]}` })),
    }), { status: 200 });
  });

  const results = await sendBatchEmails(messages);

  assert.equal(results.length, messages.length);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.url === 'https://api.resend.com/emails/batch'));
  assert.deepEqual(calls.map(call => JSON.parse(String(call.init.body)).length), [100, 100, 1]);

  assert.equal(results[5].ok, false);
  assert.equal(results[5].skipped, true);
  assert.equal(results[150].ok, false);
  assert.equal(results[150].skipped, true);

  for (let index = 0; index < messages.length; index += 1) {
    if (index === 5 || index === 150) continue;
    assert.equal(results[index].ok, true, `message ${index} should be sent`);
    assert.equal(results[index].id, `resend-user${index}@example.com`);
  }
});

test('sendBatchEmails retries individually when Resend rejects a batch with 422', async t => {
  const calls = mockFetch(t, (call) => {
    if (call.url.endsWith('/emails/batch')) {
      return new Response(JSON.stringify({ statusCode: 422, message: 'One recipient is invalid' }), { status: 422 });
    }
    const body = JSON.parse(String(call.init.body));
    if (body.to[0] === 'bounced@example.com') {
      return new Response(JSON.stringify({ statusCode: 422, message: 'The email address is invalid.' }), { status: 422 });
    }
    return new Response(JSON.stringify({ id: `single-${body.to[0]}` }), { status: 200 });
  });

  const results = await sendBatchEmails([
    { to: 'ok1@example.com', subject: 'Hi', text: 'One' },
    { to: 'bounced@example.com', subject: 'Hi', text: 'Two' },
    { to: 'ok2@example.com', subject: 'Hi', text: 'Three' },
  ]);

  assert.equal(calls.length, 4);
  assert.equal(calls[0].url, 'https://api.resend.com/emails/batch');
  assert.deepEqual(results[0], { ok: true, id: 'single-ok1@example.com' });
  assert.deepEqual(results[1], { ok: false, error: 'The email address is invalid.' });
  assert.deepEqual(results[2], { ok: true, id: 'single-ok2@example.com' });
});

test('sendBatchEmails reports a server error for every message in a failed chunk without retrying', async t => {
  const calls = mockFetch(t, () => new Response(JSON.stringify({ message: 'Resend is temporarily unavailable' }), { status: 503 }));
  const results = await sendBatchEmails([
    { to: 'a@example.com', subject: 'Hi', text: 'One' },
    { to: 'b@example.com', subject: 'Hi', text: 'Two' },
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(results, [
    { ok: false, error: 'Resend is temporarily unavailable' },
    { ok: false, error: 'Resend is temporarily unavailable' },
  ]);
});

test('sendBatchEmails skips every message when Resend is not configured', async t => {
  delete process.env.RESEND_API_KEY;
  const calls = mockFetch(t, () => new Response('{}', { status: 200 }));
  const results = await sendBatchEmails([{ to: 'a@example.com', subject: 'Hi', text: 'One' }]);
  assert.equal(calls.length, 0);
  assert.equal(results[0].skipped, true);
});

test('unsubscribe tokens round-trip, build URLs and reject tampering', () => {
  const token = createUnsubscribeToken('Customer@Example.com');
  assert.equal(verifyUnsubscribeToken(token), 'customer@example.com');
  assert.equal(verifyUnsubscribeToken('not-a-token'), null);
  assert.equal(verifyUnsubscribeToken(''), null);

  const [payload, signature] = token.split('.');
  const tampered = `${Buffer.from('other@example.com').toString('base64url')}.${signature}`;
  assert.equal(verifyUnsubscribeToken(tampered), null);
  assert.notEqual(payload, Buffer.from('other@example.com').toString('base64url'));
  assert.equal(verifyUnsubscribeToken(`${payload}.${signature}x`), null);
  assert.equal(verifyUnsubscribeToken(`${payload}.${signature}.extra`), null);

  const url = buildUnsubscribeUrl('Customer@Example.com');
  assert.ok(url.startsWith('https://shop.example.com/api/emails?action=unsubscribe&token='));
  const parsed = new URL(url);
  assert.equal(verifyUnsubscribeToken(parsed.searchParams.get('token') || ''), 'customer@example.com');
});

test('plainTextToHtml escapes HTML and converts blank lines into paragraphs', () => {
  const html = plainTextToHtml('Hello <b>Ama</b>,\n\nLine one\nLine two');
  assert.ok(html.includes('Hello &lt;b&gt;Ama&lt;/b&gt;,'));
  assert.ok(html.includes('Line one<br />Line two'));
  assert.equal((html.match(/<p /g) || []).length, 2);

  assert.equal(
    escapeHtml(`<script>"x"&'y'</script>`),
    '&lt;script&gt;&quot;x&quot;&amp;&#039;y&#039;&lt;/script&gt;',
  );
});

test('renderEmailLayout escapes headings, allows safe buttons and blocks unsafe links', () => {
  const unsafe = renderEmailLayout({
    heading: 'Hello <script>alert(1)</script>',
    bodyHtml: '<p>Body</p>',
    ctaLabel: 'Click me',
    ctaUrl: 'javascript:alert(1)',
    unsubscribeUrl: 'https://shop.example.com/unsubscribe',
  });
  assert.ok(unsafe.includes('Hello &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!unsafe.includes('javascript:alert'));
  assert.ok(!unsafe.includes('>Click me<'));
  assert.ok(unsafe.includes('href="https://shop.example.com/unsubscribe"'));
  assert.ok(unsafe.includes('Unsubscribe from updates'));

  const safe = renderEmailLayout({
    bodyHtml: '<p>Body</p>',
    ctaLabel: 'Shop now',
    ctaUrl: 'https://shop.example.com/shop',
  });
  assert.ok(safe.includes('href="https://shop.example.com/shop"'));
  assert.ok(safe.includes('>Shop now<'));
  assert.ok(safe.includes('<img src="https://shop.example.com/logo.jpeg"'));
  assert.ok(safe.includes('alt="CR Cosmetics &amp; Essentials logo"'));
});

test('renderEmailLayout omits the logo when the public site URL is not configured', () => {
  delete process.env.PUBLIC_SITE_URL;
  delete process.env.APP_URL;
  delete process.env.VERCEL_URL;
  const html = renderEmailLayout({ bodyHtml: '<p>Body</p>' });
  assert.ok(!html.includes('<img'));
});

test('absoluteUrl resolves site paths and keeps absolute URLs', () => {
  assert.equal(absoluteUrl('/shop'), 'https://shop.example.com/shop');
  assert.equal(absoluteUrl('https://other.example.com/x'), 'https://other.example.com/x');
  assert.equal(absoluteUrl(''), '');
});

test('campaignEmail personalizes subject and body and includes an unsubscribe link', () => {
  const { subject, html } = campaignEmail({
    name: 'Ama Mensah',
    subject: '{{first_name}}, your weekend offer is here',
    previewText: 'Hi {{first_name}} — a treat for you',
    message: 'Hello {{name}},\n\nYour skin deserves <care>.\n\nTreat yourself this weekend.',
    ctaLabel: 'Shop offers',
    ctaUrl: 'https://shop.example.com/offers',
    unsubscribeUrl: 'https://shop.example.com/api/emails?action=unsubscribe&token=abc',
  });

  assert.equal(subject, 'Ama, your weekend offer is here');
  assert.ok(html.includes('Hi Ama,'));
  assert.ok(html.includes('Hello Ama Mensah,'));
  assert.ok(html.includes('&lt;care&gt;'));
  assert.ok(html.includes('https://shop.example.com/offers'));
  assert.ok(html.includes('Unsubscribe from updates'));
  assert.ok(html.includes('Hi Ama — a treat for you'));
  assert.equal(personalizeText('Hi {{name}} / {{first_name}}', 'Kofi Boateng'), 'Hi Kofi Boateng / Kofi');
});

test('customerMessageEmail greets the recipient and escapes HTML', () => {
  const { subject, html } = customerMessageEmail({
    name: 'Efua Owusu',
    subject: 'About your order CR-1001',
    message: 'We tried to reach you <today>.',
  });
  assert.equal(subject, 'About your order CR-1001');
  assert.ok(html.includes('Hi Efua,'));
  assert.ok(html.includes('We tried to reach you &lt;today&gt;.'));
});

test('order received emails include order details and tracking links', () => {
  const customer = orderReceivedCustomerEmail({ order: sampleOrder, trackingUrl });
  assert.equal(customer.subject, 'Order received: CR-2042');
  assert.ok(customer.html.includes('Hi Akosua,'));
  assert.ok(customer.html.includes('CR-2042'));
  assert.ok(customer.html.includes('Shea Body Butter (Large)'));
  assert.ok(customer.html.includes('GHS 240.00'));
  assert.ok(customer.html.includes('GHS 265.00'));
  assert.ok(customer.html.includes('Today, 4pm'));
  assert.ok(customer.html.includes('Track your order'));
  assert.ok(customer.html.includes(trackingUrl.replace(/&/g, '&amp;')));

  const store = orderReceivedStoreEmail(sampleOrder);
  assert.equal(store.subject, 'New order: CR-2042');
  assert.ok(store.html.includes('Akosua Darko'));
  assert.ok(store.html.includes('GHS 265.00'));
  assert.ok(store.html.includes('Open orders in admin'));
  assert.ok(store.html.includes('https://shop.example.com/admin?tab=orders'));
});

test('order status update emails describe the new status and include rider details', () => {
  const outForDelivery = orderStatusUpdateEmail({ order: sampleOrder, status: 'Out for Delivery', trackingUrl });
  assert.equal(outForDelivery.subject, 'Order update: CR-2042 is now Out for Delivery');
  assert.ok(outForDelivery.html.includes('Your order is on its way'));
  assert.ok(outForDelivery.html.includes('Kwame Rider'));
  assert.ok(outForDelivery.html.includes('0200000000'));
  assert.ok(outForDelivery.html.includes('3:30pm'));
  assert.ok(outForDelivery.html.includes('Today, 4pm'));
  assert.ok(outForDelivery.html.includes('Track your order'));

  const delivered = orderStatusUpdateEmail({ order: sampleOrder, status: 'Delivered' });
  assert.equal(delivered.subject, 'Order update: CR-2042 is now Delivered');
  assert.ok(delivered.html.includes('Your order has been delivered'));
});

test('welcomeEmail greets the new customer with a shop link', () => {
  const { subject, html } = welcomeEmail({ name: 'Yaa Asantewaa' });
  assert.equal(subject, 'Welcome to CR Cosmetics & Essentials');
  assert.ok(html.includes('Hi Yaa,'));
  assert.ok(html.includes('https://shop.example.com/shop'));
  assert.ok(html.includes('Start shopping'));
});

test('passwordResetEmail includes a branded reset button, expiry and fallback link', () => {
  const resetUrl = 'https://shop.example.com/reset-password?token=abc_DEF-123';
  const { subject, html } = passwordResetEmail({
    name: 'Ama Mensah',
    resetUrl,
    expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
  });
  assert.equal(subject, 'Reset your CR Cosmetics & Essentials password');
  assert.ok(html.includes('Hi Ama,'));
  assert.ok(html.includes('Reset your password'));
  assert.ok(html.includes('Reset password'));
  assert.ok(html.includes('expires in 60 minutes'));
  assert.ok(html.includes(resetUrl.replace(/&/g, '&amp;')));
  assert.ok(html.includes('If you did not request a password reset'));
  assert.ok(html.includes('can only be used once'));
});

test('password reset tokens are random, URL-safe and stored as SHA-256 hashes', () => {
  const first = generatePasswordResetToken();
  const second = generatePasswordResetToken();
  assert.notEqual(first, second);
  assert.match(first, /^[A-Za-z0-9_-]{40,}$/);
  assert.equal(hashPasswordResetToken(first), hashPasswordResetToken(first));
  assert.notEqual(hashPasswordResetToken(first), hashPasswordResetToken(second));
  assert.match(hashPasswordResetToken(first), /^[a-f0-9]{64}$/);
  assert.equal(
    buildPasswordResetUrl(first, 'https://shop.example.com/'),
    `https://shop.example.com/reset-password?token=${encodeURIComponent(first)}`,
  );
  assert.equal(buildPasswordResetUrl(first, ''), '');
});

test('all email templates include the hosted company logo', () => {
  const emails = [
    orderReceivedCustomerEmail({ order: sampleOrder, trackingUrl }),
    orderReceivedStoreEmail(sampleOrder),
    orderStatusUpdateEmail({ order: sampleOrder, status: 'Delivered', trackingUrl }),
    welcomeEmail({ name: 'Yaa Asantewaa' }),
    campaignEmail({ name: 'Ama Mensah', subject: 'Weekend offer', message: 'Hello there' }),
    customerMessageEmail({ name: 'Kofi Boateng', subject: 'Order update', message: 'Hello there' }),
    passwordResetEmail({
      name: 'Yaa Asantewaa',
      resetUrl: 'https://shop.example.com/reset-password?token=abc',
    }),
  ];
  for (const email of emails) {
    assert.ok(email.html.includes('<img src="https://shop.example.com/logo.jpeg"'));
    assert.ok(email.html.includes('alt="CR Cosmetics &amp; Essentials logo"'));
  }
});

test('schedule recurrences advance weekly and keep monthly day-of-month anchoring', () => {
  assert.equal(normalizeRecurrence('weekly'), 'weekly');
  assert.equal(normalizeRecurrence('monthly'), 'monthly');
  assert.equal(normalizeRecurrence('yearly'), 'none');
  assert.equal(normalizeRecurrence(undefined), 'none');

  const jan15 = new Date('2026-01-15T09:30:00.000Z');
  assert.equal(
    computeNextScheduledAt(jan15, 'weekly')?.toISOString(),
    '2026-01-22T09:30:00.000Z',
  );
  assert.equal(computeNextScheduledAt(jan15, 'none'), null);

  const jan31 = new Date('2026-01-31T09:30:00.000Z');
  const feb = computeNextScheduledAt(jan31, 'monthly', jan31);
  assert.equal(feb?.toISOString(), '2026-02-28T09:30:00.000Z');
  const mar = computeNextScheduledAt(feb as Date, 'monthly', jan31);
  assert.equal(mar?.toISOString(), '2026-03-31T09:30:00.000Z');

  const leapJan31 = new Date('2028-01-31T09:30:00.000Z');
  const leapFeb = computeNextScheduledAt(leapJan31, 'monthly', leapJan31);
  assert.equal(leapFeb?.toISOString(), '2028-02-29T09:30:00.000Z');
});

test('computeNextRunAfter resumes a schedule at the next future occurrence', () => {
  const anchor = new Date('2026-01-05T09:00:00.000Z'); // Monday
  const wednesday = new Date('2026-01-07T12:00:00.000Z');
  assert.equal(
    computeNextRunAfter(wednesday, 'weekly', anchor)?.toISOString(),
    '2026-01-12T09:00:00.000Z',
  );
  assert.equal(
    computeNextRunAfter(new Date('2026-01-04T12:00:00.000Z'), 'weekly', anchor)?.toISOString(),
    '2026-01-05T09:00:00.000Z',
  );

  const monthlyAnchor = new Date('2026-01-31T09:00:00.000Z');
  assert.equal(
    computeNextRunAfter(new Date('2026-02-28T10:00:00.000Z'), 'monthly', monthlyAnchor)?.toISOString(),
    '2026-03-31T09:00:00.000Z',
  );
  assert.equal(
    computeNextRunAfter(new Date('2026-02-27T10:00:00.000Z'), 'monthly', monthlyAnchor)?.toISOString(),
    '2026-02-28T09:00:00.000Z',
  );
  assert.equal(computeNextRunAfter(wednesday, 'none', anchor), null);
});
