import { isReply, makePrompt } from './prompt.js';

function hasImage(message) {
    const extra = message.extra;
    return extra?.media?.some(item => item.type === 'image')
        || (Object.prototype.propertyIsEnumerable.call(extra ?? {}, 'image') && extra.image);
}

function attach(context, id, path) {
    const message = context.chat[id];
    const extra = message.extra ??= {};
    extra.inline_image = true;
    if (context.ensureMessageMediaIsArray) {
        context.ensureMessageMediaIsArray(message);
        extra.media ??= [];
        extra.media.push({ type: 'image', url: path });
        extra.media_index = extra.media.length - 1;
    } else {
        extra.image = path;
    }
    const swipe = message.swipe_info?.[message.swipe_id];
    if (swipe) swipe.extra = structuredClone(extra);
    context.updateMessageBlock(id, message, { rerenderMessage: false });
}

// One worker per tab. Re-check the original reply across both network boundaries.
export function createIllustrator({ getContext, settings, generate, upload, report }) {
    const queue = new Set();
    let running = false;

    function sameReply(job) {
        const context = getContext();
        const { message, id, text, swipe, chatId } = job;
        return context.chatId === chatId && context.chat[id] === message
            && message.mes === text && (message.swipe_id ?? 0) === swipe;
    }

    function current(job) {
        if (job.controller.signal.aborted) return false;
        if (sameReply(job) && !hasImage(job.message)) return true;
        report('回复已变化，已跳过本次配图');
        return false;
    }

    async function run(job) {
        if (!current(job)) return;
        report('正在为第 ' + job.id + ' 楼绘制插图…');
        const signal = job.controller.signal;
        const timer = setTimeout(() => job.controller.abort('timeout'), 180000);
        try {
            const image = await generate(job.options, job.prompt, signal);
            clearTimeout(timer);
            if (!current(job)) return;
            const path = await upload(image);
            if (!current(job)) return;
            const context = getContext();
            attach(context, job.id, path);
            await context.saveChat();
            if (!signal.aborted && sameReply(job)) report('插图已添加到第 ' + job.id + ' 楼');
        } catch (error) {
            if (!sameReply(job)) return;
            if (signal.reason === 'timeout') report('生图超时，请重试', true);
            else if (!signal.aborted) report(error.message, true);
        } finally {
            clearTimeout(timer);
        }
    }

    async function drain() {
        if (running) return;
        running = true;
        try {
            for (const job of queue) {
                try {
                    await run(job);
                } finally {
                    queue.delete(job);
                }
            }
        } finally {
            running = false;
        }
    }

    function enqueue(id, manual = false) {
        if (!manual && !settings.enabled) return;
        const { chatId, chat } = getContext();
        const message = chat[id];
        const skip = reason => { if (manual) report(reason, true); };
        if (!chatId || !isReply(message)) return skip('请先打开有角色回复的聊天');
        if (hasImage(message)) return skip('这条回复已有图片');
        const prompt = makePrompt(message, settings);
        if (!prompt) return skip('未找到可用的剧情或 [prompt] 标记');
        const swipe = message.swipe_id ?? 0;
        for (const job of queue) {
            if (job.message === message && job.swipe === swipe && job.text === message.mes) {
                return skip('这条回复正在配图');
            }
        }
        queue.add({
            id, chatId, message, swipe, text: message.mes, prompt,
            options: structuredClone(settings), controller: new AbortController(),
        });
        return drain();
    }

    function cancel() {
        for (const job of queue) job.controller.abort();
        queue.clear();
        report('');
    }

    return { enqueue, cancel };
}
