import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/product_ai_test';
process.env.JWT_SECRET = 'product-ai-test-secret-with-at-least-32-characters';

const {
  buildGeminiRequestBody,
  createPrompt,
  getImageModelCandidates,
  isGeneralPurposeFlashModel,
  parseModelText,
  requestProductDetails,
} = await import('../server-api/product-ai.js');

const originalFetch = globalThis.fetch;
const requestBody = JSON.stringify({ contents: [{ parts: [{ text: 'test' }] }] });

function imageRejected() {
  return new Response(JSON.stringify({
    error: { message: 'Image input modality is not enabled for this model.' },
  }), { status: 400 });
}

function success() {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: '{"name":"Test product"}' }] } }],
  }), { status: 200 });
}

test('requests detailed, business-minded descriptions without invented claims', () => {
  const prompt = createPrompt();
  assert.match(prompt, /120 to 180 words/);
  assert.match(prompt, /two short paragraphs separated by a blank line/);
  assert.match(prompt, /customer value/);
  assert.match(prompt, /Use only text and details that are clearly visible/);
  assert.match(prompt, /Never invent a brand, size, origin, ingredient/);
});

test('uses the current image-capable Flash-Lite model by default', () => {
  const candidates = getImageModelCandidates();
  assert.equal(candidates[0], 'gemini-3.5-flash-lite');
  assert.ok(candidates.includes('gemini-3.1-flash-lite'));
  assert.ok(!candidates.includes('gemini-2.0-flash-lite'));
});

test('respects an explicitly configured model and excludes specialized media models', () => {
  assert.equal(getImageModelCandidates('models/gemini-3.8-flash')[0], 'gemini-3.8-flash');
  assert.equal(isGeneralPurposeFlashModel('gemini-3.1-flash-lite'), true);
  assert.equal(isGeneralPurposeFlashModel('gemini-3.1-flash-lite-image'), false);
  assert.equal(isGeneralPurposeFlashModel('gemini-3.8-flash-tts'), false);
  assert.ok(getImageModelCandidates(undefined, ['gemini-4.1-flash']).includes('gemini-4.1-flash'));
});

test('falls back when Gemini rejects image input', async t => {
  const calls: string[] = [];
  globalThis.fetch = async input => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push(url);
    if (url.endsWith('/v1beta/models')) {
      return new Response(JSON.stringify({
        models: [
          { name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
        ],
      }), { status: 200 });
    }
    if (url.includes('/gemini-3.5-flash-lite:generateContent')) return imageRejected();
    return success();
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const result = await requestProductDetails('test-key-default-fallback', requestBody);
  assert.equal(result.response.status, 200);
  assert.equal(result.model, 'gemini-3.1-flash-lite');
  assert.equal(result.noImageCapableModel, false);
  assert.ok(calls[0].includes('/gemini-3.5-flash-lite:generateContent'));
  assert.ok(calls.some(call => call.includes('/gemini-3.1-flash-lite:generateContent')));
});

test('does not hide quota errors behind model fallback', async t => {
  const calls: string[] = [];
  globalThis.fetch = async input => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push(url);
    return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const result = await requestProductDetails('test-key-quota', requestBody, 'gemini-3.8-flash');
  assert.equal(result.response.status, 429);
  assert.equal(result.noImageCapableModel, false);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('/gemini-3.8-flash:generateContent'));
});

test('reports when every candidate rejects image input', async t => {
  globalThis.fetch = async input => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.endsWith('/v1beta/models')) {
      return new Response(JSON.stringify({ models: [] }), { status: 200 });
    }
    return imageRejected();
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const result = await requestProductDetails('test-key-no-image', requestBody);
  assert.equal(result.response.status, 400);
  assert.equal(result.noImageCapableModel, true);
});

test('multi-image prompt instructs Gemini to distinguish variations from angles', () => {
  const prompt = createPrompt(2);
  assert.match(prompt, /MULTI-IMAGE VARIATION DETECTION \(2 photos provided/);
  assert.match(prompt, /DISTINCT VARIATIONS/);
  assert.match(prompt, /SAME PRODUCT \/ MULTIPLE ANGLES/);
  assert.match(prompt, /Photo index 0/);
  assert.match(prompt, /Photo index 1/);
});

test('buildGeminiRequestBody labels multiple images in order and expands output budget', () => {
  const body = JSON.parse(buildGeminiRequestBody([
    { mimeType: 'image/jpeg', data: 'abc' },
    { mimeType: 'image/png', data: 'def' },
  ]));
  const parts = body.contents[0].parts;
  assert.equal(parts.length, 5);
  assert.equal(parts[1].text, 'Photo index 0:');
  assert.equal(parts[2].inlineData.data, 'abc');
  assert.equal(parts[3].text, 'Photo index 1:');
  assert.equal(parts[4].inlineData.data, 'def');
  assert.equal(body.generationConfig.maxOutputTokens, 3200);
  assert.ok(body.generationConfig.responseSchema.required.includes('variations'));
});

test('parseModelText maps two detected product photos to reconciled variations', () => {
  const urls = [
    'https://cdn.example.com/products/vanilla.jpg',
    'https://cdn.example.com/products/rose.jpg',
  ];
  const raw = JSON.stringify({
    name: 'Velvet Body Mist',
    brand: 'GlowCo',
    department: 'beauty',
    category: 'fragrances',
    categoryLabel: 'Body Mist',
    unit: '250ml Bottle',
    packSize: '250ml',
    description: 'Velvet Body Mist is a refreshing daily fragrance mist crafted for long-lasting everyday wear.\n\nChoose between warm vanilla or floral rose depending on your mood and occasion.',
    highlights: ['250ml bottle', 'Everyday mist', 'Two signature scents', 'Travel friendly'],
    seoTitle: 'Velvet Body Mist 250ml | GlowCo',
    seoDescription: 'Shop Velvet Body Mist by GlowCo in Vanilla and Rose 250ml bottles.',
    seoSlug: 'velvet-body-mist',
    origin: 'Ghana',
    details: { howToUse: 'Spray lightly on pulse points.', ingredients: '', benefits: 'Refreshing daily scent.' },
    hasVariations: true,
    primaryImageIndex: 1,
    options: [{ name: 'Scent', values: ['Vanilla'] }],
    variations: [
      {
        name: 'Vanilla',
        imageIndex: 0,
        unit: '250ml',
        description: 'Warm, creamy vanilla body mist in a 250ml spray bottle for soft everyday wear.',
        optionValues: [{ name: 'Scent', value: 'Vanilla' }],
      },
      {
        name: 'Rose',
        imageIndex: 1,
        unit: '250ml',
        description: '',
        optionValues: [{ name: 'Scent', value: 'Rose' }],
      },
    ],
  });

  const parsed = parseModelText(raw, urls);
  assert.ok(parsed);
  assert.equal(parsed.hasVariations, true);
  assert.equal(parsed.primaryImageUrl, urls[1]);
  assert.deepEqual(parsed.options, [{ name: 'Scent', values: ['Vanilla', 'Rose'] }]);
  assert.equal(parsed.variations.length, 2);
  assert.equal(parsed.variations[0].imageUrl, urls[0]);
  assert.deepEqual(parsed.variations[0].options, { Scent: 'Vanilla' });
  assert.equal(parsed.variations[1].imageUrl, urls[1]);
  assert.deepEqual(parsed.variations[1].options, { Scent: 'Rose' });
  assert.match(parsed.variations[1].description, /Velvet Body Mist — Rose \(250ml\)/);
});

test('parseModelText collapses degenerate variation lists to hasVariations false', () => {
  const urls = [
    'https://cdn.example.com/products/front.jpg',
    'https://cdn.example.com/products/back.jpg',
  ];
  const raw = JSON.stringify({
    name: 'Shea Butter Cream',
    brand: 'Pure',
    department: 'beauty',
    category: 'skincare',
    categoryLabel: 'Face Cream',
    unit: '100ml Jar',
    packSize: '100ml',
    description: 'Pure Shea Butter Cream hydrates dry skin.\n\nIdeal for daily morning and evening moisturising.',
    highlights: ['100ml jar'],
    seoTitle: 'Pure Shea Butter Cream',
    seoDescription: 'Hydrating 100ml shea butter cream for daily skin care.',
    seoSlug: 'pure-shea-butter-cream',
    origin: '',
    details: { howToUse: '', ingredients: '', benefits: '' },
    hasVariations: true,
    primaryImageIndex: 0,
    options: [{ name: 'Size', values: ['100ml'] }],
    variations: [
      {
        name: '100ml',
        imageIndex: 0,
        unit: '100ml',
        description: 'Standard 100ml jar.',
        optionValues: [{ name: 'Size', value: '100ml' }],
      },
      {
        name: 'Invalid out of range',
        imageIndex: 5,
        unit: '200ml',
        description: 'Should be ignored.',
        optionValues: [{ name: 'Size', value: '200ml' }],
      },
    ],
  });

  const parsed = parseModelText(raw, urls);
  assert.ok(parsed);
  assert.equal(parsed.hasVariations, false);
  assert.deepEqual(parsed.options, []);
  assert.deepEqual(parsed.variations, []);
});
