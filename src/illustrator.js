import { extractionMessages, parseDraft } from './profiles.js';
import { ask, draw, listModels, queryQuota, validateNovel } from './providers.js';
import { compilePrompt, parsePlan } from './prompt.js';
import { insertShots, isStory, marker, strip, readShots, reply, prepareStory } from './story.js';
import { createQueue } from './queue.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const timeout = () => AbortSignal.timeout(300000);
const testAnswer = [{ role: 'user', content: 'Reply with OK.' }];

export function createIllustrator({ getContext, settings, upload, ui, render, generate = draw, analyze = ask, query = queryQuota }) {
    const queue = createQueue(ui.queue);
    let nextAllowed = 0;
    function error(e) {
        const message = e.name === 'TimeoutError' ? '请求超时，请核实服务端状态后继续'
            : e.message === 'Failed to fetch' ? '连接失败，请检查接口地址和跨域设置' : e.message;
        ui.log('任务暂停 · ' + message, true);
    }
    function test() {
        const config = structuredClone(settings);
        queue.add({ key: 'test', name: '测试 LLM', error, async run(job, status) {
            status('连接测试中');
            await analyze({ ...config, tokens: 128 }, testAnswer, timeout(), getContext().getRequestHeaders);
            if (!job.stopped) ui.log('LLM 连接成功');
        } });
    }

    async function refresh(config, job) {
        const applicable = () => !job.stopped && config.naiKey === settings.naiKey && config.naiUrl === settings.naiUrl;
        if (!applicable()) return;
        ui.quota('正在查询…');
        try {
            const data = await query(config, AbortSignal.timeout(12000));
            if (applicable()) ui.quota(data);
        } catch (e) {
            if (applicable()) ui.quota('查询失败 · ' + e.message);
        } finally {
            if (job.stopped && config.naiKey === settings.naiKey && config.naiUrl === settings.naiUrl) ui.quota('查询已停止');
        }
    }

    function quota() {
        const config = structuredClone(settings);
        queue.add({ key: 'quota', name: '查询 NovelAI 额度', error, async run(job, status) {
            status('正在查询额度');
            await refresh(config, job);
        } });
    }

    function draft(name, entries, kind, done) {
        const config = structuredClone(settings);
        const messages = extractionMessages(name, entries, kind);
        return queue.add({
            key: 'draft', name: 'AI 建档 · ' + name,
            cancel: () => done(null, '建档已停止'),
            error: e => {
                done(null, e.message);
                error(e);
            },
            async run(job, status) {
                status('正在提取角色 DNA');
                try {
                    const raw = await analyze({ ...config, temperature: 0.15, tokens: 1024 }, messages, timeout(), getContext().getRequestHeaders);
                    if (!job.stopped) done(parseDraft(name, raw, kind));
                } catch (e) {
                    if (job.stopped) return;
                    if (e.name === 'TimeoutError') throw e;
                    done(null, e.message);
                }
            },
        });
    }

    function models(done) {
        const { llmUrl, llmKey, proxy } = settings;
        return queue.add({
            key: 'models', name: '拉取模型列表',
            cancel: () => done(null, '已取消拉取'),
            error: e => done(null, e.message),
            async run(job, status) {
                status('正在拉取模型列表');
                try {
                    const names = await listModels({ llmUrl, llmKey, proxy }, AbortSignal.timeout(20000), getContext().getRequestHeaders);
                    if (!job.stopped) done(names);
                } catch (e) {
                    if (!job.stopped) done(null, e.name === 'TimeoutError' ? '拉取超时，仍可手动填写模型 ID' : e.message);
                }
            },
        });
    }

    function publish(id, message, swipe, nextText, picture) {
        const ctx = getContext();
        // Swipes may share references in older chats. Detach before editing our metadata.
        const extra = message.extra = { ...message.extra };
        if (extra.display_text === message.mes) extra.display_text = nextText;
        message.mes = nextText;
        if (picture) {
            extra.stImage = { ...extra.stImage, [picture.id]: { path: picture.path, seed: picture.seed } };
        }
        if (Array.isArray(message.swipes)) message.swipes[swipe] = nextText;
        const info = message.swipe_info?.[swipe];
        if (info) info.extra = structuredClone(extra);
        ctx.updateMessageBlock(id, message);
        render(id);
        return ctx.saveChat();
    }

    async function clearFloor(id) {
        const { chat, chatId } = getContext();
        const message = chat[id];
        if (!chatId || !isStory(message)) return;
        const swipe = message.swipe_id ?? 0;
        const clean = strip(message.mes);
        if (clean === message.mes && !message.extra?.stImage) return;
        queue.cancelMatching(job => job.message === message && job.swipe === swipe);
        const extra = { ...message.extra };
        delete extra.stImage;
        if (extra.display_text) extra.display_text = strip(extra.display_text);
        message.extra = extra;
        try {
            await publish(id, message, swipe, clean);
            ui.log(`第 ${id} 楼 · 已删除本楼插图与提示词`);
        } catch (e) {
            ui.log('删除后保存失败 · ' + e.message, true);
        }
    }

    function enqueue(id, { auto = false, edit, floor = false } = {}) {
        const { chatId, chat, getRequestHeaders, uuidv4 } = getContext();
        const message = chat[id];
        const skip = text => { if (!auto) ui.log(text, true); };
        if (!chatId || !(floor || edit ? isStory(message) : reply(message))) return skip('请先打开含角色回复的聊天');
        if (message.extra?.display_text && message.extra.display_text !== message.mes) {
            return skip('请切回原文后再配图，当前显示的是替代文本');
        }
        const config = structuredClone(settings);
        if (floor) config.autoDraw = true;
        const swipe = message.swipe_id ?? 0;
        let text = message.mes;
        if (auto && (!config.enabled || text.includes('`STIMG:'))) return;
        const key = JSON.stringify([chatId, id, swipe, edit?.id || 'turn', text]);
        const name = `第 ${id} 楼 · ${edit ? '重绘单张' : '剧情配图'}`;
        const accepted = queue.add({ key, name, error, message, swipe, run: async (job, status) => {
            const current = () => {
                if (job.stopped) return false;
                const now = getContext();
                if (now.chatId === chatId && now.chat[id] === message && message.mes === text
                    && (message.swipe_id ?? 0) === swipe) return true;
                ui.log(name + ' · 原回复已变化，停止写入');
                return false;
            };
            if (!current()) return;
            let shots = readShots(text);
            if (edit) {
                if (!shots.some(s => s.raw === edit.raw)) throw new Error('该插画已经变化，请重新打开编辑器');
                shots = [edit];
            } else if (!shots.length) {
                status('正在过滤剧情');
                let story;
                try { story = await prepareStory(chat, id, config); }
                catch (e) { if (current()) ui.log(e.message, true); return; }
                if (!current()) return;
                if (!story.lines.length) return skip('过滤后没有可分析的正文');
                if (auto && story.lines.reduce((sum, line) => sum + line.text.length, 0) < config.minimum) return;
                if (config.autoDraw) validateNovel(config);
                status('LLM 正在分析剧情', '…');
                const { profiles, messages } = compilePrompt(config, story);
                if (profiles.length) ui.log(name + ' · 命中角色 ' + profiles.map(p => p.name).join('、'));
                const raw = await analyze(config, messages, timeout(), getRequestHeaders);
                if (!current()) return;
                ui.result(raw);
                shots = parsePlan(raw, story.lines, config.count, profiles).map(s => ({ ...s, id: uuidv4() }));
                text = insertShots(text, story.lines, shots);
                await publish(id, message, swipe, text);
                if (!current()) return;
                ui.log(name + ' · 已插入 ' + shots.length + ' 个分镜');
                if (!config.autoDraw) return;
            } else {
                shots = shots.filter(s => !message.extra?.stImage?.[s.id]?.path);
                if (!shots.length) {
                    const note = '本楼插画已完成，点击图片下方的编辑按钮可重绘';
                    if (floor) globalThis.toastr?.info(note, 'ST Image');
                    return ui.log(note);
                }
            }

            for (const [i, shot] of shots.entries()) {
                if (!current()) return;
                const progress = `${i + 1}/${shots.length}`;
                const delay = nextAllowed - Date.now();
                if (delay > 0) {
                    status('等待生图间隔', progress);
                    await wait(delay);
                }
                if (!current()) return;
                status('NovelAI 正在绘制', progress);
                let image;
                try {
                    image = await generate(config, shot, timeout());
                } finally {
                    nextAllowed = Date.now() + config.interval * 1000;
                }
                if (!current()) return;
                status('正在保存插画', progress);
                const path = await upload(image);
                if (!current()) return;
                const next = edit ? text.replace(edit.raw, () => marker(edit)) : text;
                text = next;
                await publish(id, message, swipe, text, { path, seed: image.seed, id: shot.id });
                if (!current()) return;
                ui.log(`${name} · ${progress} 已保存`);
                if (config.refreshQuota && ui.quota && current()) await refresh(config, job);
            }
        } });
        if (!accepted) skip('该任务已在队列中');
    }
    return { enqueue, clearFloor, models, test, draft, quota, cancel: queue.cancel, resume: queue.resume };
}
