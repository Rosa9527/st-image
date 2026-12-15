import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIllustrator } from '../src/illustrator.js';
import { initSettings } from '../src/settings.js';

function setup(overrides = {}) {
    const message = { mes: '海边的清晨', swipe_id: 0, swipe_info: [{}], extra: {} };
    const chat = [message, { mes: '渔船靠岸。' }];
    const calls = [];
    const context = {
        chatId: 'harbor', chat, ensureMessageMediaIsArray() {},
        updateMessageBlock(id) { calls.push('render ' + id); },
        async saveChat() { calls.push('save'); },
    };
    const settings = initSettings({});
    settings.enabled = true;
    const worker = createIllustrator({
        settings, getContext: () => context,
        generate: async () => { calls.push('generate'); return 'data'; },
        upload: async () => { calls.push('upload'); return '/local.png'; },
        report: (text, failed) => { if (failed) calls.push(text); },
        ...overrides,
    });
    return { ...worker, settings, message, context, calls };
}

test('a duplicate event triggers one request and persists the attachment on the active swipe', async () => {
    const { enqueue, message, calls } = setup();
    const done = enqueue(0);
    enqueue(0);
    await done;
    await enqueue(0);
    assert.deepEqual(calls, ['generate', 'upload', 'render 0', 'save']);
    assert.equal(message.mes, '海边的清晨');
    assert.deepEqual(message.extra.media, [{ type: 'image', url: '/local.png' }]);
    assert.deepEqual(message.swipe_info[0].extra, message.extra);
});

test('skip user, system, empty, illustrated and disabled replies, allow manual generation', async () => {
    const { context, settings, enqueue, calls } = setup();
    for (const flags of [{ is_user: true }, { is_system: true }, { mes: ' ' }, { extra: { image: 'old' } }]) {
        context.chat[0] = { mes: 'reply', ...flags };
        await enqueue(0);
    }
    settings.enabled = false;
    await enqueue(1);
    assert.deepEqual(calls, []);
    await enqueue(1, true);
    assert.equal(calls[0], 'generate');
});

test('discard results after a chat change, edit, swipe or deletion', async () => {
    for (const mutate of [
        ctx => { ctx.chatId = 'other'; },
        ctx => { ctx.chat[0].mes = 'edited'; },
        ctx => { ctx.chat[0].swipe_id = 1; },
        ctx => { ctx.chat.shift(); },
    ]) {
        const { enqueue, context, calls } = setup();
        const done = enqueue(0);
        mutate(context);
        await done;
        assert.deepEqual(calls, ['generate']);
    }
});

test('recheck the target after uploading', async () => {
    const { enqueue, message, calls } = setup({
        upload: async () => { message.swipe_id++; return '/local.png'; },
    });
    await enqueue(0);
    assert.deepEqual(calls, ['generate']);
    assert.equal(message.extra.media, undefined);
});

test('cancel interrupts in-flight work and drops pending jobs', async () => {
    let signal;
    const { enqueue, cancel, calls } = setup({
        generate: async (_settings, _prompt, s) => { signal = s; },
    });
    const done = enqueue(0);
    enqueue(1);
    cancel();
    await done;
    assert.equal(signal.aborted, true);
    assert.deepEqual(calls, []);
});

test('the queue recovers from provider errors and supports manual retry', async () => {
    let first = true;
    const { enqueue, calls } = setup({
        generate: async () => {
            if (first) {
                first = false;
                throw new Error('offline');
            }
            return 'ok';
        },
    });
    const done = enqueue(0);
    enqueue(1);
    await done;
    await enqueue(0, true);
    assert.deepEqual(calls, ['offline', 'upload', 'render 1', 'save', 'upload', 'render 0', 'save']);
});
