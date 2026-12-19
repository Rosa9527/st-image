// The numeric suffix is a position within this shot, not a profile ID.
// Repair only the character wrappers. Leave the original response in the log.
export function normalizeCharacters(xml) {
    let image = 0, slot = 0;
    let inPrompts = false, inCharacter = false;
    const repaired = new Set();
    const tags = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)(image|prompts|character(?:_\d+)?|viewer|profile|visible|prompt|uc)(?:\s[^<>]*)?>/g;
    const text = xml.replace(tags, (raw, closing, tag) => {
        if (!tag || raw.endsWith('/>')) return raw;
        if (tag === 'image') {
            if (!closing) image++;
            inPrompts = false;
            return raw;
        }
        if (tag === 'prompts') {
            if (closing && inCharacter) throw new Error(`第 ${image} 镜角色 ${slot} 缺少结束标签，请检查日志`);
            inPrompts = !closing;
            inCharacter = false;
            slot = 0;
            return raw;
        }
        if (!inPrompts) return raw;
        if (tag.startsWith('character')) {
            if (Boolean(closing) !== inCharacter) {
                throw new Error(`第 ${image} 镜角色标签未配对，请检查日志`);
            }
            inCharacter = !closing;
            if (!closing) slot++;
            const name = 'character_' + slot;
            if (tag === name) return raw;
            repaired.add(image);
            return raw.replace(tag, name);
        }
        // A viewer/profile field outside a closed character starts a new layer.
        // Require its own prompt and closing wrapper in the normal validation.
        if (!closing && !inCharacter && (tag === 'viewer' || tag === 'profile')) {
            inCharacter = true;
            repaired.add(image);
            return '<character_' + (++slot) + '>' + raw;
        }
        if (!inCharacter) throw new Error(`第 ${image} 镜的 ${tag} 缺少所属角色，请检查日志`);
        return raw;
    });
    return { xml: text, repaired: [...repaired] };
}
