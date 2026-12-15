import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePrompt } from '../src/prompt.js';
import { buildRequest, generateImage } from '../src/providers.js';
import { initSettings } from '../src/settings.js';

function options() {
    const settings = initSettings({});
    settings.openai = { address: 'https://example.org/v1/', key: 'example' };
    return settings;
}

test('story mode filters reasoning and bounds the scene to the latest text', () => {
    const message = { name: '旅人', mes: '<think>不要发送</think>窗外下雪了' };
    const prompt = makePrompt(message, options());
    assert.doesNotMatch(prompt, /不要发送/);
    assert.match(prompt, /旅人[\s\S]*窗外下雪了/);
    assert.doesNotMatch(makePrompt({ mes: '开头' + '雪'.repeat(3000) }, options()), /开头/);
});

test('both modes prefer the first complete prompt block, tag mode skips untagged replies', () => {
    const settings = options();
    settings.style = 'ink';
    const message = { mes: '剧情 [PROMPT] red\nleaves [/PROMPT] [prompt]ignored[/prompt]' };
    for (const mode of ['story', 'tag']) {
        settings.mode = mode;
        assert.equal(makePrompt(message, settings), 'ink, red\nleaves');
    }
    assert.equal(makePrompt({ mes: '[prompt]unfinished' }, settings), '');
});

test('OpenAI normalizes endpoints once, preserving custom paths and query parameters', () => {
    const settings = options();
    for (const suffix of ['', '/', '/v1/', '/v1/images/generations']) {
        settings.openai.address = 'https://example.org' + suffix;
        const { url, headers, body } = buildRequest(settings, 'snow');
        assert.equal(url.href, 'https://example.org/v1/images/generations');
        assert.equal(headers.Authorization, 'Bearer example');
        assert.deepEqual(body, { model: 'gpt-image-1', size: '1024x1024', n: 1, prompt: 'snow' });
    }
    settings.openai.address = 'https://example.org/custom/v2?version=1';
    assert.equal(buildRequest(settings, 'snow').url.href, 'https://example.org/custom/v2/images/generations?version=1');
    settings.openai.address = '';
    assert.throws(() => buildRequest(settings, 'test'), /地址/);
});

test('WebUI receives numeric dimensions and no OpenAI credentials', () => {
    const settings = { ...options(), provider: 'webui', size: '1024x1536' };
    const { url, headers, body } = buildRequest(settings, 'snow');
    assert.equal(url.pathname, '/sdapi/v1/txt2img');
    assert.equal(headers.Authorization, undefined);
    assert.deepEqual(body, { prompt: 'snow', width: 1024, height: 1536, batch_size: 1, n_iter: 1 });
});

test('handle Images and WebUI responses, invalid data and HTTP errors', async t => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgQIAzG2zBgAAAABJRU5ErkJggg==';
    const replies = [
        Response.json({ data: [{ b64_json: png }] }),
        Response.json({ images: ['data:image/png;base64,' + png] }),
        Response.json({ images: ['bad'] }),
        Response.json({ error: { message: 'quota exceeded' } }, { status: 429 }),
    ];
    t.mock.method(globalThis, 'fetch', async () => replies.shift());
    const generate = () => generateImage(options(), 'test');
    for (let i = 0; i < 2; i++) assert.deepEqual(await generate(), { base64: png, format: 'png' });
    await assert.rejects(generate(), /无效/);
    await assert.rejects(generate(), /429.*quota exceeded/);
});
