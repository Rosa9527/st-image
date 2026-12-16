import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importPresets } from '../src/presets.js';
import { compilePrompt, locateShot } from '../src/prompt.js';
import { ask, listModels, decodeImage, draw, novelRequest } from '../src/providers.js';
import { initSettings } from '../src/settings.js';
import { storyContext } from '../src/story.js';

const defaults = () => initSettings({});
const shot = { scene: '2girls, night', characters: [
    { prompt: 'girl, scarf', uc: 'hat' }, { prompt: 'girl, glasses', uc: '' },
] };
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgQIAzG2zBgAAAABJRU5ErkJggg==';

test('migration does not reuse an image API token for text analysis or enable automatic requests', () => {
    const legacy = { enabled: true, openai: { key: 'legacy' }, style: 'watercolor' };
    const settings = initSettings({ stImage: legacy });
    assert.equal(settings.enabled, false);
    assert.equal(settings.llmKey, '');
    assert.equal(settings.style, legacy.style);
    assert.equal(settings.legacy, legacy);
});

test('uses enabled preset entries, latest input and cleaned numbered plot', () => {
    const config = defaults();
    config.presets = importPresets({ NAI_V5: { entries: [
        { content: 'ignore', enabled: false },
        { content: '{{上下文}} {{正文}} {{用户需求}} {{角色启用列表}} {{世界书触发}}', enabled: true },
    ] } });
    config.cast = 'red coat';
    const story = storyContext([
        { name: 'A', mes: '前情' }, { is_user: true, mes: '出发' },
        { mes: '<think>秘密</think>港口\n\n海雾' },
    ], 2, 0);
    const text = compilePrompt(config, story).messages[1].content;
    assert.match(text, /出发.*\[P1\] 港口\n\[P2\] 海雾/);
    assert.match(text, /red coat/);
    assert.doesNotMatch(text, /ignore|前情|秘密|\{\{/);
    assert.throws(() => importPresets({ entries: [] }));
});

test('V5 Full Medium maps model and keeps independent positive and negative character layers', () => {
    const body = novelRequest(defaults(), shot);
    const p = body.parameters;
    assert.equal(body.model, 'nai-diffusion-5-full-medium');
    assert.deepEqual([p.params_version, p.steps, p.sampler, p.n_samples], [4, 14, 'k_euler_ancestral', 1]);
    assert.deepEqual([p.width, p.height], [832, 1216]);
    assert(!('cfg_rescale' in p || 'noise_schedule' in p));
    assert.equal(p.v4_prompt.caption.base_caption, body.input);
    assert.deepEqual(p.v4_prompt.caption.char_captions.map(c => c.char_caption), ['girl, scarf', 'girl, glasses']);
    assert.deepEqual(p.v4_negative_prompt.caption.char_captions.map(c => c.char_caption), ['hat', '']);
});

test('High uses 23 steps, landscape dimensions and the chosen seed', () => {
    const body = novelRequest({ ...defaults(), effort: 'high', seed: 7, size: '1216x832' }, shot);
    assert.equal(body.model, 'nai-diffusion-5-full');
    const { width, height, steps, seed } = body.parameters;
    assert.deepEqual([width, height, steps, seed], [1216, 832, 23, 7]);
});

test('direct endpoints normalize paths, isolate keys and decode images', async t => {
    const config = { ...defaults(), model: 'm', llmKey: 'abc', naiKey: 'def', proxy: false, llmUrl: 'https://example.org/v1/chat/completions/' };
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        calls.push([url.href, options.headers.Authorization]);
        return calls.length === 1 ? Response.json({ choices: [{ message: { content: 'ok' } }] }) : Response.json({ images: [png] });
    });
    assert.equal(await ask(config, []), 'ok');
    assert.equal((await draw(config, shot)).base64, png);
    assert.deepEqual(calls, [
        ['https://example.org/v1/chat/completions', 'Bearer abc'],
        ['https://image.novelai.net/ai/generate-image', 'Bearer def'],
    ]);
    assert.equal((await decodeImage(Buffer.from(png, 'base64'))).format, 'png');
    await assert.rejects(decodeImage(Buffer.from('<html>error</html>')), /有效/);
});

test('rate limit errors surface without automatic resubmission', async t => {
    const fn = t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'slow down' }, { status: 429 }));
    await assert.rejects(draw({ ...defaults(), naiKey: 'test' }, shot), /429.*slow down/);
    assert.equal(fn.mock.callCount(), 1);
});

test('locate by paragraph or unique literal quote, tolerate typography and reject ambiguous guesses', () => {
    const lines = [{ text: '她举起了伞。' }, { text: '远处是**蓝色**的船（旧）。' }, { text: '她举起了伞。' }];
    assert.equal(locateShot(lines, 'P3', '她举起了伞'), 2);
    assert.equal(locateShot(lines, '', '蓝色的船(旧)'), 1);
    assert.equal(locateShot(lines, '1', '远处是'), 1);
    assert.throws(() => locateShot(lines, '', '她举起了伞'), /定位/);
    assert.throws(() => locateShot(lines, '4', '.*'), /定位/);
});

test('model list supports direct root, versioned and full completion URLs without a model ID', async t => {
    const urls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        urls.push(url.href);
        assert.equal(options.method, 'GET');
        assert.equal(options.headers.Authorization, 'Bearer test-token');
        return Response.json({ data: [{ id: 'm10' }, { id: 'm2' }, 'm10', {}, null, '  '] });
    });
    for (const base of ['', '/v1/', '/v1/chat/completions/', '/relay/v1/chat/completions?flag=1']) {
        const ids = await listModels({ llmUrl: 'https://example.org' + base, llmKey: 'test-token', proxy: false });
        assert.deepEqual(ids, ['m2', 'm10']);
    }
    assert.deepEqual(urls, [...Array(3).fill('https://example.org/v1/models'), 'https://example.org/relay/v1/models?flag=1']);
});

test('model list uses the ST status endpoint and independent LLM authorization in proxy mode', async t => {
    const config = { llmUrl: 'https://example.org/relay/v1/chat/completions', llmKey: 'Bearer example', proxy: true };
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(url, '/api/backends/chat-completions/status');
        assert.equal(options.headers['X-CSRF-Token'], 'local');
        assert.deepEqual(JSON.parse(options.body), {
            custom_url: 'https://example.org/relay/v1', custom_include_headers: '{"Authorization":"Bearer example"}',
            chat_completion_source: 'custom',
        });
        return Response.json({ models: [{ name: 'example' }] });
    });
    assert.deepEqual(await listModels(config, undefined, () => ({ 'X-CSRF-Token': 'local' })), ['example']);
    await assert.rejects(listModels({ ...config, llmKey: '' }), /密钥/);
});

test('model discovery reports errors and empty lists', async t => {
    const config = { llmUrl: 'https://example.org', llmKey: '', proxy: false };
    const replies = [Response.json({}, { status: 401 }), Response.json({ data: [] })];
    t.mock.method(globalThis, 'fetch', async () => replies.shift());
    await assert.rejects(listModels(config), /401/);
    await assert.rejects(listModels(config), /为空/);
});

test('LLM reads split final text without treating reasoning as part of the draft', async t => {
    const config = { ...defaults(), llmUrl: 'https://example.org', model: 'm', proxy: false };
    const replies = [
        [{ type: 'reasoning', text: 'ignore' }, { type: 'text', text: '{"dna":' }, { type: 'output_text', text: '{}}' }],
        '<think>notes</think>\n{"dna":{}}',
    ];
    t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { content: replies.shift() } }] }));
    assert.equal(await ask(config, []), '{"dna":{}}');
    assert.equal(await ask(config, []), '<think>notes</think>\n{"dna":{}}');
});

test('LLM distinguishes truncation, reasoning-only, filtered, empty and malformed responses without retrying', async t => {
    const config = { ...defaults(), llmUrl: 'https://example.org', model: 'm', proxy: false, tokens: 4096 };
    const cases = [
        [{ choices: [{ finish_reason: 'length', message: { reasoning_content: 'private', content: null } }] }, /截断.*4096/],
        [{ choices: [{ finish_reason: 'length', message: { content: '{"dna":' } }] }, /截断/],
        [{ choices: [{ message: { reasoning_content: 'private', content: '' } }] }, /只返回了推理/],
        [{ choices: [{ message: { content: '<thinking>private</thinking>' } }] }, /只返回了推理/],
        [{ choices: [{ finish_reason: 'content_filter', message: {} }] }, /过滤/],
        [{ choices: [{ finish_reason: 'stop', message: { content: null } }] }, /正文为空.*stop/],
        [{ error: { message: 'provider failed' } }, /provider failed/],
        [{ choices: [] }, /choices/],
    ];
    let index = 0;
    t.mock.method(globalThis, 'fetch', async () => Response.json(cases[index++][0]));
    for (const [, pattern] of cases) {
        await assert.rejects(ask(config, []), e => pattern.test(e.message) && !e.message.includes('private'));
    }
    assert.equal(index, cases.length);
});

test('the 20000 token default replaces the old value once and keeps other custom limits', () => {
    assert.equal(defaults().tokens, 20000);
    const store = { stImage: { version: 7, tokens: 8192 } };
    assert.equal(initSettings(store).tokens, 20000);
    store.stImage.tokens = 8192;
    assert.equal(initSettings(store).tokens, 8192);
    for (const tokens of [4096, 32768]) {
        assert.equal(initSettings({ stImage: { version: 7, tokens } }).tokens, tokens);
    }
});
