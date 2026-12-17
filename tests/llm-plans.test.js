import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { deletePlan, llmDefaults, planNames, savePlan, switchPlan } from '../src/llm-plans.js';
import { ask } from '../src/providers.js';

const previous = {
    version: 10, llmUrl: 'https://example.invalid/v1', llmKey: 'first-key', model: 'first',
    tokens: 3072, proxy: false, temperature: 0, naiKey: 'nai', depth: 4, minimum: 50,
};

test('old connections become the default plan and survive new, switch and reload', () => {
    const settings = initSettings({ stImage: { ...previous } });
    assert.deepEqual(planNames(settings), ['默认方案']);
    assert.equal(settings.thinking, 'default');
    savePlan(settings, 'rename', '  旧连接  ');
    savePlan(settings, 'new', '新连接');
    for (const [key, value] of Object.entries(llmDefaults)) assert.equal(settings[key], value);
    assert.equal(settings.otherLlmPlans[0].naiKey, undefined);
    Object.assign(settings, { llmKey: 'second-key', model: 'second', thinking: 'max', depth: 8 });
    const loaded = initSettings({ stImage: JSON.parse(JSON.stringify(settings)) });
    assert.equal(loaded.llmPlanName, '新连接');
    switchPlan(loaded, '旧连接');
    for (const key of Object.keys(llmDefaults)) assert.equal(loaded[key], previous[key] ?? llmDefaults[key]);
    assert.equal(loaded.depth, 8);
    assert.equal(loaded.naiKey, 'nai');
    switchPlan(loaded, '新连接');
    assert.equal(loaded.llmKey, 'second-key');
    assert.equal(loaded.model, 'second');
    assert.equal(loaded.thinking, 'max');
    assert.equal(loaded.proxy, true);
});

test('copy, rename, validation and deletion keep the original connection independent', () => {
    const settings = initSettings({ stImage: { ...previous, thinking: 'high' } });
    savePlan(settings, 'copy', '备用');
    assert.equal(settings.llmKey, previous.llmKey);
    assert.equal(settings.thinking, 'high');
    Object.assign(settings, { llmKey: 'backup-key', thinking: 'disabled' });
    assert.throws(() => savePlan(settings, 'rename', '默认方案'), /存在/);
    assert.throws(() => savePlan(settings, 'new', ' '), /名称/);
    assert.throws(() => switchPlan(settings, 'missing'), /找不到/);
    assert.equal(settings.llmPlanName, '备用');
    deletePlan(settings);
    assert.equal(settings.llmPlanName, '默认方案');
    assert.equal(settings.thinking, 'high');
    assert.equal(settings.llmKey, previous.llmKey);
    assert(!JSON.stringify(settings).includes('backup-key'));
    assert.throws(() => deletePlan(settings), /至少/);
});

for (const proxy of [true, false]) {
    test('DeepSeek thinking at every level via ' + (proxy ? 'SillyTavern' : 'direct HTTP'), async t => {
        let request;
        t.mock.method(globalThis, 'fetch', async (url, options) => {
            request = JSON.parse(options.body);
            assert.equal(String(url), proxy ? '/api/backends/chat-completions/generate' : previous.llmUrl + '/chat/completions');
            return Response.json({ choices: [{ message: { content: 'OK', reasoning_content: 'private' } }] });
        });
        for (const thinking of ['default', 'disabled', 'low', 'high', 'max', undefined]) {
            const config = { ...previous, proxy, thinking, otherLlmPlans: [{ llmKey: 'inactive-key' }] };
            assert.equal(await ask(config, [], undefined, () => ({})), 'OK');
            assert(!JSON.stringify(request).includes('inactive-key'));
            const params = proxy ? JSON.parse(request.custom_include_body ?? '{}') : request;
            assert.equal(request.max_tokens, 3072);
            if (thinking === 'default' || thinking === undefined) {
                assert.equal(request.custom_include_body, undefined);
                assert.equal(params.thinking, undefined);
                assert.equal(params.reasoning_effort, undefined);
                assert.equal(request.temperature, 0);
            } else if (thinking === 'disabled') {
                assert.deepEqual(params.thinking, { type: 'disabled' });
                assert.equal(params.reasoning_effort, undefined);
                assert.equal(request.temperature, 0);
            } else {
                assert.deepEqual(params.thinking, { type: 'enabled' });
                assert.equal(params.reasoning_effort, thinking);
                assert.equal(request.temperature, undefined);
            }
        }
    });
}
