import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQueue } from '../src/queue.js';
import { createIllustrator } from '../src/illustrator.js';
import { initSettings } from '../src/settings.js';
import { storyLines, insertShots, readShots, hidePrompts, preview, strip } from '../src/story.js';

const plot = '<think>不画</think>\n\n海浪\n\n\n<!--annotation-->\n灯塔';
const shots = [0, 1].map(index => ({
    index, id: crypto.randomUUID(), scene: 'scene ' + index, title: '镜头', characters: [],
}));
const marked = insertShots(plot, storyLines(plot), shots);

test('offsets retain original markup, restore exact text and hide prompts before Markdown', () => {
    assert.deepEqual(storyLines(plot).map(l => l.text), ['海浪', '灯塔']);
    assert(marked.indexOf('scene 0') < marked.indexOf('灯塔'));
    assert(marked.indexOf('灯塔') < marked.indexOf('scene 1'));
    assert.deepEqual(readShots(marked).map(s => s.id), shots.map(s => s.id));
    const context = [{ mes: marked }];
    hidePrompts(context);
    assert.equal(context[0].mes, plot);
    assert(!preview(marked).includes('scene'));
});

test('literal markup, backticks and macros round-trip without creating live tags', () => {
    const scene = '<tag> ` code {{user}} & "quoted"';
    const text = insertShots(plot, storyLines(plot), [{ ...shots[0], scene }]);
    assert(!text.includes('{{user}}') && !text.includes('<tag>'));
    assert.equal(readShots(text)[0].scene, scene);
});

function setup({ quota, ...overrides } = {}) {
    const calls = [];
    const notices = [];
    const message = { mes: marked, swipe_id: 0, swipe_info: [{}], swipes: [marked] };
    const context = {
        chatId: 'one', chat: [message],
        updateMessageBlock() { calls.push('render'); },
        async saveChat() { calls.push('save'); },
    };
    const settings = { ...initSettings({}), interval: 0, enabled: true };
    let state, finish;
    const done = new Promise(resolve => finish = resolve);
    const worker = createIllustrator({
        settings, getContext: () => context, render() {},
        generate: async (_, shot) => { calls.push(shot.scene); return { seed: 1 }; },
        upload: async () => { calls.push('upload'); return '/user/images/st-image/one.png'; },
        ui: {
            quota,
            toast(text, kind) { notices.push({ text, kind }); },
            queue(s) { state = s; if (!s.active && !s.pending.length) finish(); },
            log(text, failed) { if (failed) calls.push(text); },
        },
        ...overrides,
    });
    return { ...worker, done, calls, message, context, notices, get state() { return state; } };
}

test('save each image before generating another, keep the active swipe, ignore duplicate auto events', async () => {
    const { enqueue, done, calls, message } = setup();
    enqueue(0);
    enqueue(0, { auto: true });
    await done;
    assert.deepEqual(calls, ['scene 0', 'upload', 'render', 'save', 'scene 1', 'upload', 'render', 'save']);
    assert.equal(message.swipes[0], message.mes);
    assert.deepEqual(message.swipe_info[0].extra, message.extra);
    assert.equal(Object.keys(message.extra.stImage).length, 2);
});

test('continue only missing shots', async () => {
    const { enqueue, done, calls, message } = setup();
    message.extra = { stImage: { [shots[0].id]: { path: 'existing.png' } } };
    enqueue(0);
    await done;
    assert.deepEqual(calls, ['scene 1', 'upload', 'render', 'save']);
});

test('discard late images on switch, edit, swipe, removal or cancellation', async () => {
    for (const mutate of [
        worker => { worker.context.chatId = 'two'; },
        worker => { worker.message.mes = 'edited'; },
        worker => { worker.message.swipe_id++; },
        worker => { worker.context.chat.pop(); },
        worker => worker.cancel(true),
    ]) {
        let finish, start;
        const started = new Promise(resolve => start = resolve);
        const worker = setup({ generate: async () => new Promise(resolve => { finish = resolve; start(); }) });
        worker.enqueue(0);
        await started;
        mutate(worker);
        finish({ seed: 1 });
        await worker.done;
        assert.deepEqual(worker.calls, []);
        assert(!worker.notices.some(n => n.kind === 'success'));
    }
});

test('late uploads are not committed to another swipe', async () => {
    const { enqueue, message, done, calls } = setup({ upload: async () => { message.swipe_id++; return '/one.png'; } });
    enqueue(0);
    await done;
    assert.deepEqual(calls, ['scene 0']);
});

test('new turns and redraws share a single queue that pauses after an error', async () => {
    let active = 0, peak = 0, paused, finish;
    const waiting = new Promise(resolve => paused = resolve);
    const done = new Promise(resolve => finish = resolve);
    const order = [];
    const queue = createQueue(s => {
        if (s.paused) paused();
        if (!s.active && !s.pending.length) finish();
    }, null);
    function add(key) {
        return queue.add({ key, error: e => order.push(e.message), run: async () => {
            peak = Math.max(peak, ++active);
            order.push(key);
            await new Promise(resolve => setTimeout(resolve, 5));
            active--;
            if (key === 'a') throw new Error('429');
        } });
    }
    add('a');
    assert.equal(add('a'), false);
    add('b');
    add('c');
    await waiting;
    assert.deepEqual(order, ['a', '429']);
    queue.resume();
    await done;
    assert.deepEqual(order, ['a', '429', 'b', 'c']);
    assert.equal(peak, 1);
});

test('quota is awaited after each save and quota failure does not pause subsequent images', async () => {
    const states = [];
    const { calls, enqueue, done } = setup({
        quota: value => states.push(value),
        async query() {
            await new Promise(resolve => setTimeout(resolve, 5));
            calls.push('quota');
            if (calls.filter(s => s === 'quota').length === 1) throw new Error('HTTP 503');
            return { percent: 74 };
        },
    });
    enqueue(0);
    await done;
    assert.deepEqual(calls, [
        'scene 0', 'upload', 'render', 'save', 'quota',
        'scene 1', 'upload', 'render', 'save', 'quota',
    ]);
    assert.match(states[1], /503/);
    assert.deepEqual(states.at(-1), { percent: 74 });
});

test('each shot is wrapped independently, mixed old/new sources strip exactly and unrelated markup stays intact', () => {
    const original = '码头。  \r\n<image>非本插件的内容</image>\r\n下一行';
    const inserted = insertShots(original, storyLines(original), shots.map(s => ({ ...s, index: 0 })));
    assert.equal((inserted.match(/<image>`STIMG:/g) || []).length, 2);
    const [one] = readShots(inserted);
    assert(one.raw.startsWith('<image>') && one.raw.endsWith('</image>'));
    const mixed = inserted.replace(one.raw, one.raw.slice(7, -8));
    assert.equal(readShots(mixed).length, 2);
    assert.equal(strip(mixed), original);
    assert.equal(strip(inserted), original);
    assert.equal((preview(mixed).match(/<image>/g) || []).length, 1);
    assert.deepEqual(storyLines(mixed).map(l => l.text), ['码头。', '下一行']);
});

test('clearing a floor preserves other swipes, other floors and original non-plugin metadata', async () => {
    const { clearFloor, message, context, calls } = setup();
    const shared = { stImage: { [shots[0].id]: { path: 'old' } }, display_text: marked, other: 'keep' };
    message.extra = shared;
    message.swipes.push(marked);
    message.swipe_info.push({ extra: shared });
    context.chat.push({ mes: marked, extra: shared });
    await clearFloor(0);
    assert.deepEqual(message.swipes, [plot, marked]);
    assert.equal(message.mes, plot);
    assert.deepEqual(message.extra, { display_text: plot, other: 'keep' });
    assert.deepEqual(message.swipe_info[0].extra, message.extra);
    assert.equal(message.swipe_info[1].extra.stImage[shots[0].id].path, 'old');
    assert.equal(context.chat[1].mes, marked);
    assert.equal(context.chat[1].extra.display_text, marked);
    await clearFloor(0);
    assert.deepEqual(calls, ['render', 'save']);
});

test('clear during a draw discards late results and leaves work for another floor queued', async () => {
    const started = Promise.withResolvers();
    const response = Promise.withResolvers();
    let requests = 0;
    const worker = setup({ generate: async () => {
        if (++requests > 1) return { seed: 2 };
        started.resolve();
        return response.promise;
    } });
    const other = { mes: marked };
    worker.context.chat.push(other);
    worker.enqueue(0);
    worker.enqueue(1);
    await started.promise;
    await worker.clearFloor(0);
    response.resolve({ seed: 1 });
    await worker.done;
    assert.equal(worker.message.mes, plot);
    assert(!worker.message.extra.stImage);
    assert.equal(Object.keys(other.extra.stImage).length, 2);
    assert.equal(requests, 3);
    assert.equal(worker.calls.filter(c => c === 'upload').length, 2);
});

test('automated analysis ignores filtered-only replies and checks minimum after filtering', async () => {
    for (const [text, minimum] of [
        ['<planning>不要发送</planning>', 0],
        ['<planning>隐藏的部分不应该贡献字数</planning>短文', 3],
        ['仅有旁注', 0],
    ]) {
        const settings = { ...initSettings({}), enabled: true, autoDraw: false, minimum,
            regexRules: [{ pattern: '仅有旁注', flags: 'g', replacement: '' }] };
        let sent = false;
        const worker = setup({ settings, analyze: async () => { sent = true; } });
        worker.message.mes = text;
        worker.enqueue(0, { auto: true });
        await worker.done;
        assert.equal(sent, false);
        assert.deepEqual(worker.notices, []);
        assert.deepEqual(worker.calls, []);
        assert.equal(worker.message.mes, text);
    }
});

test('each image reports progress and success only after saving, background quota refresh is silent', async () => {
    const worker = setup({ quota() {}, query: async () => ({ percent: 80 }) });
    const saved = Promise.withResolvers();
    const saving = Promise.withResolvers();
    worker.context.saveChat = () => { saving.resolve(); return saved.promise; };
    worker.enqueue(0);
    await saving.promise;
    assert.deepEqual(worker.notices.map(n => n.kind), ['progress']);
    saved.resolve();
    await worker.done;
    assert.deepEqual(worker.notices.map(n => n.kind), ['progress', 'success', 'progress', 'success']);
    assert.deepEqual(worker.notices.map(n => n.text.slice(-3)), ['1/2', '1/2', '2/2', '2/2']);
    assert(worker.notices.every(n => n.text.includes('第 0 楼')));
});

test('a failed save never announces image success', async () => {
    const worker = setup();
    worker.context.saveChat = async () => { throw new Error('保存失败'); };
    worker.enqueue(0);
    await worker.done;
    assert.deepEqual(worker.notices.map(n => n.kind), ['progress']);
    assert.match(worker.calls.at(-1), /任务暂停.*保存失败/);
});

test('analysis and draft notices are emitted when the LLM actually starts, not when queued', async () => {
    const response = Promise.withResolvers();
    const started = Promise.withResolvers();
    const worker = setup({
        settings: { ...initSettings({}), autoDraw: false },
        analyze: async () => { started.resolve(); return response.promise; },
    });
    worker.message.mes = plot;
    worker.enqueue(0);
    await started.promise;
    worker.draft('林雾', [{ title: '人物', content: '林雾' }], 'original', () => {});
    assert.equal(worker.notices.length, 1);
    assert.match(worker.notices[0].text, /LLM 正在分析剧情/);
    worker.cancel(true);
    response.resolve('');
    await worker.done;
    assert.equal(worker.notices.length, 1);

    const draft = setup({ analyze: async () => 'invalid JSON' });
    draft.draft('林雾', [{ title: '人物', content: '林雾' }], 'original', () => {});
    await draft.done;
    assert.deepEqual(draft.notices.map(n => n.kind), ['progress', 'error']);
    assert.match(draft.notices[0].text, /提取角色 DNA/);
});

test('manual quota checks report remaining percentage without hiding zero', async () => {
    const worker = setup({ quota() {}, query: async () => ({ percent: 0 }) });
    worker.quota();
    await worker.done;
    assert.equal(worker.notices[0].kind, 'success');
    assert.match(worker.notices[0].text, /剩余额度 0%/);
});

test('only newly queued work reports waiting, including tasks added during a pause', async () => {
    const waiting = [];
    const failed = Promise.withResolvers();
    const queue = createQueue(({ waiting: job, paused }) => {
        if (job) waiting.push([job.key, paused]);
        if (paused) failed.resolve();
    }, null);
    queue.add({ key: 'active', run: async () => { throw Error('paused'); }, error() {} });
    queue.add({ key: 'next' });
    queue.add({ key: 'next' });
    await failed.promise;
    queue.add({ key: 'last' });
    queue.cancel(true);
    assert.deepEqual(waiting, [['next', false], ['last', true]]);
});

test('DNA extraction and connection checks use the configured output budget through the ST proxy', async t => {
    const settings = { ...initSettings({}), llmUrl: 'https://example.invalid/v1', llmKey: 'stub', model: 'test', tokens: 6144 };
    const worker = setup({ settings });
    worker.context.getRequestHeaders = () => ({});
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        const body = JSON.parse(options.body);
        requests.push({ url, body });
        // Simulate a model spending more than the old 1024 tokens before replying.
        if (body.max_tokens < 1500) {
            return Response.json({ choices: [{ finish_reason: 'length', message: { reasoning_content: '...', content: null } }] });
        }
        const content = body.messages.length === 1 ? 'OK' : '{"dna":{"hair":["black hair"]}}';
        return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    });
    let result;
    worker.draft('林雾', [{ title: '外貌', content: '林雾的黑发' }], 'original', (data, error) => { result = { data, error }; });
    worker.test();
    await worker.done;
    assert.equal(result.error, undefined);
    assert.equal(result.data.dna.hair, 'black hair');
    assert.deepEqual(requests.map(r => r.body.max_tokens), [6144, 6144]);
    assert(requests.every(r => r.url === '/api/backends/chat-completions/generate'));
    assert.equal(requests[0].body.temperature, 0.15);
    assert.equal(requests[1].body.temperature, settings.temperature);
});

test('cancelOne targets the selected queue entry and preserves FIFO, even when keys are reused', async () => {
    const release = Promise.withResolvers();
    const done = Promise.withResolvers();
    const calls = [];
    let state;
    const queue = createQueue(s => { state = s; }, null);
    const add = (key, label) => queue.add({
        key, name: 'same title',
        cancel() { calls.push('cancel ' + label); },
        async run() {
            calls.push('start ' + label);
            if (label === 'first') await release.promise;
            if (label === 'replacement') done.resolve();
        },
    });
    add('a', 'first');
    add('b', 'middle');
    add('c', 'last');
    const first = state.active;
    const middle = state.pending[0];
    queue.cancelOne(middle);
    queue.cancelOne(first);
    assert(first.stopped);
    assert(add('a', 'replacement'));
    queue.cancelOne(first);
    queue.cancelOne(middle);
    assert.deepEqual(state.pending.map(job => job.key), ['c', 'a']);
    assert.deepEqual(calls, ['start first', 'cancel middle', 'cancel first']);
    release.resolve();
    await done.promise;
    assert.deepEqual(calls.slice(3), ['start last', 'start replacement']);
});

test('cancelOne works while paused and does not resume other jobs', async () => {
    let state;
    const suspended = Promise.withResolvers();
    const done = Promise.withResolvers();
    const calls = [];
    const queue = createQueue(s => {
        state = s;
        if (!s.active && s.paused) suspended.resolve();
    }, null);
    queue.add({ key: 'bad', run: async () => { throw Error('429'); }, error() {} });
    queue.add({ key: 'skip', cancel: () => calls.push('cancel'), run: () => calls.push('wrong') });
    queue.add({ key: 'next', run() { calls.push('next'); done.resolve(); } });
    await suspended.promise;
    queue.cancelOne(state.pending[0]);
    assert(state.paused);
    assert.deepEqual(calls, ['cancel']);
    queue.resume();
    await done.promise;
    assert.deepEqual(calls, ['cancel', 'next']);
});

test('individual cancellation releases a queued form and discards a late image before starting another floor', async () => {
    const drawing = Promise.withResolvers();
    const response = Promise.withResolvers();
    const requests = [];
    const form = [];
    const worker = setup({
        generate: async (_, shot) => {
            requests.push(shot.scene);
            if (requests.length === 1) {
                drawing.resolve();
                return response.promise;
            }
            return { seed: 7 };
        },
    });
    worker.context.chat.push({ mes: marked });
    worker.enqueue(0);
    await drawing.promise;
    worker.draft('林雾', [{ title: '外貌', content: '黑发' }], 'original', (data, error) => form.push([data, error]));
    worker.enqueue(1);
    worker.cancelOne(worker.state.pending[0]);
    assert.deepEqual(form, [[null, '建档已停止']]);
    worker.cancelOne(worker.state.active);
    assert.equal(requests.length, 1);
    response.resolve({ seed: 3 });
    await worker.done;
    assert.equal(requests.length, 3);
    assert(!worker.message.extra?.stImage);
    assert.equal(Object.keys(worker.context.chat[1].extra.stImage).length, 2);
    assert.equal(worker.calls.filter(c => c === 'upload').length, 2);
});

test('stopping during the drawing interval releases the queue for a non-image task', { timeout: 2000 }, async () => {
    const worker = setup({
        settings: { ...initSettings({}), interval: 120 },
        analyze: async () => 'OK',
    });
    worker.enqueue(0);
    worker.test();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(worker.state.active.status, '等待生图间隔');
    worker.cancelOne(worker.state.active);
    await worker.done;
    assert.equal(worker.calls.filter(c => c === 'upload').length, 1);
    assert.equal(worker.notices.at(-1).text, 'LLM 连接成功');
});

test('a cancelled request settling with an error does not block the next task', async () => {
    const response = Promise.withResolvers();
    const started = Promise.withResolvers();
    const worker = setup({
        generate: () => { started.resolve(); return response.promise; },
        analyze: async () => 'OK',
    });
    worker.enqueue(0);
    worker.test();
    await started.promise;
    worker.cancelOne(worker.state.active);
    response.reject(new Error('HTTP 400'));
    await worker.done;
    assert.equal(worker.state.paused, false);
    assert.equal(worker.notices.at(-1).text, 'LLM 连接成功');
    assert.deepEqual(worker.calls, []);
});

test('missing POV name skips analysis without billing or pausing and does not block existing shots', async () => {
    const settings = { ...initSettings({}), povEnabled: true, povName: '   ', enabled: true, interval: 0 };
    let requests = 0;
    const worker = setup({ settings, analyze: async () => { requests++; } });
    worker.message.mes = plot;
    worker.context.chat.push({ mes: marked });
    worker.enqueue(0, { auto: true });
    worker.enqueue(1);
    await worker.done;
    assert.equal(requests, 0);
    assert.equal(worker.state.paused, false);
    assert.match(worker.calls[0], /视角人物/);
    assert.equal(worker.calls.filter(c => c === 'upload').length, 2);
});

test('queued LLM requests keep the selected plan and do not copy inactive credentials', async () => {
    const settings = { ...initSettings({}), model: 'first', thinking: 'low', llmKey: 'first-key' };
    const seen = [];
    const worker = setup({ settings, analyze: async config => {
        seen.push([config.model, config.thinking, config.llmKey, config.otherLlmPlans]);
        return 'OK';
    } });
    settings.otherLlmPlans = [{ name: '备用', llmKey: 'inactive' }];
    worker.draft('林雾', [{ title: '外貌', content: '黑发' }], 'original', () => {});
    worker.test();
    Object.assign(settings, { model: 'second', thinking: 'high', llmKey: 'second-key' });
    await worker.done;
    assert.deepEqual(seen, Array(2).fill(['first', 'low', 'first-key', undefined]));
});
