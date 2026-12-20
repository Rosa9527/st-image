import { splitTags } from './profiles.js';

export const roles = { system: '系统', user: '用户', assistant: '助手' };
export const fixed = {
    context: ['前文与玩家输入', '按 LLM 页的额外历史条数取前文，并附上本轮玩家输入。'],
    cast: ['角色档案与补充设定', '发送命中档案和常驻设定，按人物编号合入 DNA。'],
    notes: ['本轮选镜偏好', '附加总览内的选镜偏好。张数上限始终有效。'],
    shotPlan: ['整轮选镜表', '先确定主画面、入选段落、镜头顺序和跨镜连续性。可在日志查看。'],
    shotSheet: ['分镜设计稿', '每镜记录取景与光线、逐人动作和互动关系。第一人称另记观察者视野。可在日志查看。'],
};

const words = text => Array.isArray(text) ? text.join(', ') : typeof text === 'string' ? text : '';

export function entry(data = {}) {
    return {
        name: data.name?.trim() || '新条目',
        role: Object.hasOwn(roles, data.role) ? data.role : 'user',
        content: data.content ?? '',
        enabled: ![false, 'false', 0].includes(data.enabled),
        triggerMode: data.triggerMode === 'trigger' ? 'trigger' : 'always',
        triggerWords: words(data.triggerWords),
        andTriggerWords: words(data.andTriggerWords),
    };
}

export function preset(name, entries, options = {}) {
    return {
        name, entries: entries.map(entry),
        fixed: Object.fromEntries(Object.keys(fixed).map(key => [key, options?.[key] !== false])),
    };
}

export function importPresets(data, fallback = '导入预设') {
    const source = data?.context_presets ?? data?.test_context_profiles ?? data;
    const records = Array.isArray(source?.entries) ? [[source.name || fallback, source]] :
        Object.entries(source ?? {}).filter(([, item]) => Array.isArray(item?.entries));
    if (!records.length) throw new Error('未找到包含 entries 的分镜预设');
    return records.map(([name, item]) => {
        if (typeof name !== 'string' || (!item.entries.length && item.format !== 'st-image/1') ||
            item.entries.some(e => typeof e?.content !== 'string' || (e.name != null && typeof e.name !== 'string'))) {
            throw new Error('预设条目为空或格式错误，未导入');
        }
        return preset(name.trim() || fallback, item.entries, item.fixed);
    });
}

export function exportPreset({ name, entries, fixed }) {
    return { format: 'st-image/1', ...preset(name, entries, fixed) };
}

export function uniqueName(presets, name) {
    let candidate = name;
    for (let i = 2; presets.some(p => p.name === candidate); i++) candidate = name + ' (' + i + ')';
    return candidate;
}

export function activeEntries(entries, lines) {
    const normalize = s => s.normalize('NFKC').toLowerCase();
    const plot = normalize(lines.map(line => line.text).join('\n'));
    const matches = words => splitTags(words).some(word => plot.includes(normalize(word)));
    return entries.filter(e => e.enabled && e.content.trim() &&
        (e.triggerMode !== 'trigger' || (matches(e.triggerWords) && (!e.andTriggerWords.trim() || matches(e.andTriggerWords)))));
}
