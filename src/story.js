import { filterText } from './filters.js';

// Recognize only our own markers, including pre-v0.6 unwrapped ones.
const token = /`STIMG:([a-f0-9-]{36}) (\{[^`\n]*\})`/i;
const tag = new RegExp('<image>\\s*' + token.source + '\\s*</image>|' + token.source, 'gi');
const block = new RegExp('\\n\\n(?:' + tag.source + ')\\n\\n', 'gi');
export const strip = text => text.replace(block, '').replace(tag, '');
export const preview = text => text.replace(tag, raw => '`STIMG:' + raw.match(token)[1] + '`');

export function marker({ id, title, scene, characters }) {
    // Escape markup and macro delimiters inside JSON string literals only.
    const json = JSON.stringify({ title, scene, characters }).replace(/"(?:[^"\\]|\\.)*"/g, value =>
        value.replace(/[`<>&{}]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')));
    return '<image>`STIMG:' + id + ' ' + json + '`</image>';
}

export function readShots(text) {
    return [...text.matchAll(tag)].map(([raw]) => {
        const [, id, json] = raw.match(token);
        let shot;
        try { shot = JSON.parse(json); } catch { throw new Error('插图标记损坏，请检查消息源文'); }
        if (typeof shot?.scene !== 'string' || !shot.scene.trim() || !Array.isArray(shot.characters)
            || shot.characters.length > 5 || shot.characters.some(c => typeof c?.prompt !== 'string')) throw new Error('插图缺少场景或角色');
        return { ...shot, id, raw };
    });
}

export function reply(m) {
    return isStory(m) && !m.is_user;
}

export function isStory(m) {
    return m && !m.is_system && typeof m.mes === 'string' && m.mes.trim() && m.mes.trim() !== '...';
}

// Mask ignored spans without moving offsets into the original message.
export function storyLines(text, options, scope = 'plot') {
    const mask = s => s.replace(/[^\r\n]/g, ' ');
    const source = filterText(text.replace(tag, mask), options, scope);
    const cleaned = source.text.replace(/<(think|thinking|reasoning|details|style|script|image|statusbar|summary)\b[^>]*>[\s\S]*?(?:<\/\1>|$)|<!--[\s\S]*?-->|```[\s\S]*?(?:```|$)/gi, mask);
    const lines = [];
    for (const match of cleaned.matchAll(/[^\r\n]+/g)) {
        const visible = match[0].replace(/<[^>]*>/g, mask).trimEnd();
        const end = match.index + visible.length;
        if (visible.trim()) lines.push({ text: visible.trim(), end: source.ends?.[end] ?? end });
    }
    return lines;
}

export function storyContext(chat, id, depth, options) {
    const clean = m => storyLines(m.mes, options, 'context').map(l => l.text).join('\n');
    const prior = chat.slice(0, id).filter(m => !m.is_system && m.mes);
    const user = prior.at(-1)?.is_user ? clean(prior.pop()) : '';
    const history = depth ? prior.slice(-depth).map(m => {
        const text = clean(m);
        return text && m.name + '：' + text;
    }).filter(Boolean).join('\n') : '';
    return { user, history, lines: storyLines(chat[id].mes, options) };
}

// Isolate user patterns from the UI thread. Never fall back to sending unfiltered
// content on a timeout or worker failure.
export async function prepareStory(chat, id, { depth = 0, hidePlanning, regexRules = [] }) {
    const options = { hidePlanning, regexRules: regexRules.filter(r => r.enabled !== false) };
    if (!options.regexRules.length || typeof Worker === 'undefined') return storyContext(chat, id, depth, options);
    const messages = chat.slice(0, id).filter(m => !m.is_system && m.mes).slice(-depth - 1);
    messages.push(chat[id]);
    const worker = new Worker(new URL('./filter-worker.js', import.meta.url), { type: 'module' });
    let timer;
    try {
        return await new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error('正则处理超时，请检查或关闭耗时的规则')), 5000);
            worker.onerror = () => reject(new Error('无法加载正则处理模块，请刷新酒馆'));
            worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.story);
            worker.postMessage({
                chat: messages.map(({ name, is_user, mes }) => ({ name, is_user, mes })), depth, options,
            });
        });
    } finally {
        clearTimeout(timer);
        worker.terminate();
    }
}

export function insertShots(text, lines, shots) {
    for (const shot of [...shots].reverse()) {
        const end = lines[shot.index].end;
        text = text.slice(0, end) + '\n\n' + marker(shot) + '\n\n' + text.slice(end);
    }
    return text;
}

export function hidePrompts(chat) {
    for (const m of chat) {
        if (m.mes?.includes('`STIMG:')) m.mes = strip(m.mes);
    }
}
