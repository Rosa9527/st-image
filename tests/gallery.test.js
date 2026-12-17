import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatImages, deleteImage, imagePath, listImages } from '../src/gallery.js';
import { marker } from '../src/story.js';

const path = '/user/images/st-image/one.png';
const other = '/user/images/st-image/other.webp';
const id = '12345678-1234-1234-1234-123456789abc';
const mes = marker({ id, title: '海岸', scene: 'coast', characters: [] });
function setup(t, response) {
    const requests = [], redraw = [];
    const extra = { keep: true, stImage: { [id]: { path: path.slice(1), seed: 23 }, b: { path: other } } };
    const message = { mes, extra, swipe_id: 0, swipes: [mes, mes], swipe_info: [{ extra }, { extra }] };
    const ctx = {
        chatId: 'A', chat: [message], getRequestHeaders: () => ({ 'X-CSRF-Token': 'mock' }),
        updateMessageBlock: index => redraw.push(index), saveChat: t.mock.fn(),
    };
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        requests.push([url, options.method, options.headers, JSON.parse(options.body)]);
        return response ?? new Response('OK');
    });
    return { ctx, message, requests, redraw };
}

test('gallery lists the plugin folder newest first and accepts only local image paths', async t => {
    const { ctx, requests } = setup(t, Response.json(['other.webp', 'one.png', 'one.png', 'x.jpg', '../a.jpg', 'a.svg', null]));
    assert.deepEqual(await listImages(ctx), [other, path, '/user/images/st-image/x.jpg']);
    assert.deepEqual(requests, [['/api/images/list', 'POST', { 'X-CSRF-Token': 'mock' },
        { folder: 'st-image', sortField: 'date', sortOrder: 'desc' }]]);
    for (const bad of ['https://host' + path, path + '?q', path + '/../a.jpg', '/user/images/other/a.png', 'one.png', null]) {
        assert.equal(imagePath(bad), null);
        await assert.rejects(deleteImage(() => ctx, bad), /路径/);
    }
    assert.equal(requests.length, 1);
});

test('gallery matches titles on visible and alternate replies without double counting', t => {
    const { ctx, message } = setup(t);
    message.extra = { stImage: { b: { path: other } } };
    message.swipe_info[0].extra = message.extra;
    const index = chatImages(ctx.chat);
    assert.equal(index.size, 2);
    assert.deepEqual(index.get(path), { floor: 0, swipe: 1, title: '海岸', seed: 23 });
    assert.equal(index.get(other).swipe, undefined);
});

test('delete cleans all matching paths in the current chat, keeping prompts and unrelated pictures', async t => {
    const { ctx, requests, redraw, message } = setup(t);
    const original = message.extra;
    await deleteImage(() => ctx, path);
    assert.deepEqual(requests, [['/api/images/delete', 'POST', { 'X-CSRF-Token': 'mock' }, { path }]]);
    assert.deepEqual(redraw, [0]);
    assert.equal(ctx.saveChat.mock.callCount(), 1);
    assert.equal(message.mes, mes);
    assert.deepEqual(message.swipes, [mes, mes]);
    assert.ok(original.stImage[id]);
    for (const reply of [message, ...message.swipe_info]) {
        assert.deepEqual(reply.extra, { keep: true, stImage: { b: { path: other } } });
    }
});

test('failed file deletion leaves the chat untouched', async t => {
    const { ctx, message, redraw } = setup(t, new Response('', { status: 403 }));
    const original = structuredClone(message);
    await assert.rejects(deleteImage(() => ctx, path), /403/);
    assert.deepEqual(message, original);
    assert.deepEqual(redraw, []);
    assert.equal(ctx.saveChat.mock.callCount(), 0);
});

test('a chat switch during deletion cannot overwrite either chat', async t => {
    const { ctx, message } = setup(t);
    const original = structuredClone(message);
    const pending = deleteImage(() => ctx, path);
    ctx.chatId = 'B';
    ctx.chat = [structuredClone(message)];
    await pending;
    assert.deepEqual(message, original);
    assert.deepEqual(ctx.chat[0], original);
    assert.equal(ctx.saveChat.mock.callCount(), 0);
});

test('deleting the previous file does not remove a replacement saved while waiting', async t => {
    const { ctx, message, redraw } = setup(t);
    const pending = deleteImage(() => ctx, path);
    message.extra = { stImage: { [id]: { path: other } } };
    await pending;
    assert.equal(message.extra.stImage[id].path, other);
    assert.deepEqual(redraw, []);
    assert.equal(ctx.saveChat.mock.callCount(), 1);
});
