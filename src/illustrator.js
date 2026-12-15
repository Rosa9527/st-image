import { extractionMessages, matchProfiles, parseDraft } from './profiles.js';
import { ask, draw, queryQuota, validateNovel } from './providers.js';
import { buildMessages, parsePlan } from './prompt.js';
import { insertShots, marker, readShots, reply, storyContext, storyLines } from './story.js';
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

    function enqueue(id, { auto = false, edit } = {}) {
        const { chatId, chat, getRequestHeaders, uuidv4 } = getContext();
        const message = chat[id];
        const skip = text => { if (!auto) ui.log(text, true); };
        if (!chatId || !reply(message)) return skip('请先打开含角色回复的聊天');
        if (message.extra?.display_text && message.extra.display_text !== message.mes) {
            return skip('请切回原文后再配图，当前显示的是替代文本');
        }
        const config = structuredClone(settings);
        const swipe = message.swipe_id ?? 0;
        let text = message.mes;
        if (auto && (!config.enabled || text.includes('`STIMG:') ||
            storyLines(text).map(l => l.text).join('').length < config.minimum)) return;
        const key = JSON.stringify([chatId, id, swipe, edit?.id || 'turn', text]);
        const name = `第 ${id} 楼 · ${edit ? '重绘单张' : '剧情配图'}`;
        const accepted = queue.add({ key, name, error, run: async (job, status) => {
            const current = () => {
                if (job.stopped) return false;
                const now = getContext();
                if (now.chatId === chatId && now.chat[id] === message && message.mes === text
                    && (message.swipe_id ?? 0) === swipe) return true;
                ui.log(name + ' · 原回复已变化，停止写入');
                return false;
            };
            if (!current()) return;
            const publish = async (nextText, picture) => {
                const extra = message.extra ??= {};
                if (extra.display_text === text) extra.display_text = nextText;
                text = message.mes = nextText;
                if (picture) {
                    extra.stImage ??= {};
                    extra.stImage[picture.id] = { path: picture.path, seed: picture.seed };
                }
                if (Array.isArray(message.swipes)) message.swipes[swipe] = text;
                const info = message.swipe_info?.[swipe];
                if (info) info.extra = structuredClone(extra);
                getContext().updateMessageBlock(id, message);
                render(id);
                await getContext().saveChat();
            };

            let shots = readShots(text);
            if (edit) {
                if (!shots.some(s => s.raw === edit.raw)) throw new Error('该插画已经变化，请重新打开编辑器');
                shots = [edit];
            } else if (!shots.length) {
                if (config.autoDraw) validateNovel(config);
                const story = storyContext(chat, id, config.depth);
                if (!story.lines.length) throw new Error('没有可分析的正文');
                status('LLM 正在分析剧情', '…');
                const profiles = matchProfiles(config.profiles ?? [], story.lines);
                if (profiles.length) ui.log(name + ' · 命中角色 ' + profiles.map(p => p.name).join('、'));
                const raw = await analyze(config, buildMessages(config, story, profiles), timeout(), getRequestHeaders);
                if (!current()) return;
                ui.result(raw);
                shots = parsePlan(raw, story.lines, config.count, profiles).map(s => ({ ...s, id: uuidv4() }));
                await publish(insertShots(text, story.lines, shots));
                ui.log(name + ' · 已插入 ' + shots.length + ' 个分镜');
                if (!config.autoDraw) return;
            } else {
                shots = shots.filter(s => !message.extra?.stImage?.[s.id]?.path);
                if (!shots.length) return ui.log('本楼插画已完成，点击图片下方的编辑按钮可重绘');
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
                await publish(next, { path, seed: image.seed, id: shot.id });
                ui.log(`${name} · ${progress} 已保存`);
                if (config.refreshQuota && ui.quota && current()) await refresh(config, job);
            }
        } });
        if (!accepted) skip('该任务已在队列中');
    }
    return { enqueue, test, draft, quota, cancel: queue.cancel, resume: queue.resume };
}
