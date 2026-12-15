export function isReply(message) {
    return Boolean(message && !message.is_user && !message.is_system
        && typeof message.mes === 'string' && message.mes.trim() && message.mes.trim() !== '...');
}

export function makePrompt(message, settings) {
    const text = message.mes
        .replace(/<think\b[^>]*>[\s\S]*?(?:<\/think>|$)/gi, '')
        .replace(/```[\s\S]*?(?:```|$)/g, '')
        .trim();
    const tagged = text.match(/\[prompt\]([\s\S]*?)\[\/prompt\]/i)?.[1].trim();
    if (!tagged && (settings.mode === 'tag' || !text)) return '';

    const scene = tagged || text.slice(-2400);
    const style = settings.style.trim();
    if (tagged || settings.provider === 'webui') {
        return [style, scene].filter(Boolean).join(', ');
    }
    return [
        '请为以下剧情画一幅插图。定格最后一个场景，表现人物动作、环境与光影。画面中不要出现文字、对白框或水印。',
        style && '画风与人物设定：' + style,
        message.name && '当前角色：' + message.name,
        '剧情：' + scene,
    ].filter(Boolean).join('\n');
}
