// Tokenize comments and CDATA as whole strings, including any example tags.
// Match a stray affirmative viewer flag only when the next layer begins
// with its own affirmative flag. Otherwise keep the missing-opener path.
const protectedText = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/;
const viewerFlag = /<viewer>\s*(?:true|1|yes)\s*<\/viewer>/;
const nextLayer = /\s*<character(?:_\d+)?(?:\s[^<>]*)?>\s*/;
const duplicateViewer = `(${viewerFlag.source})(?=${nextLayer.source}${viewerFlag.source})`;
const tagToken = /<(\/?)(image|prompts|character(?:_\d+)?|viewer|profile|visible|prompt|uc)(?:\s[^<>]*)?>/;
const tokens = new RegExp([protectedText.source, duplicateViewer, tagToken.source].join('|'), 'g');

// The numeric suffix is a position within this shot, not a profile ID.
// Repair only the character wrappers. Leave the original response in the log.
export function normalizeCharacters(xml) {
    let image = 0, slot = 0;
    let inPrompts = false, inCharacter = false;
    const repaired = new Set();
    const text = xml.replace(tokens, (raw, duplicate, closing, tag) => {
        if (duplicate && inPrompts && !inCharacter) {
            repaired.add(image);
            return '';
        }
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

// Read direct text and nested sections separately. textContent alone would
// erase the boundaries between sections in the NovelAI caption.
function readSections(element, label, fields) {
    if (!element?.children.length) return { base: element?.textContent.trim() || '' };
    const text = [];
    for (const child of element.childNodes) {
        if (child.nodeType === 3 || child.nodeType === 4) text.push(child.textContent);
        if (child.nodeType !== 1) continue;
        const name = child.tagName;
        if (!Object.hasOwn(fields, name) || fields[name] !== undefined || child.children.length) {
            throw new Error(label + '的分段标签未知、重复或嵌套错误，请检查日志');
        }
        fields[name] = child.textContent.trim();
    }
    const base = text.map(t => {
        const part = t.replace(/^[,，\s]+/g, '').trimEnd();
        return /^text\s*:/i.test(part) ? part : part.replace(/[,，\s]+$/g, '');
    }).filter(Boolean).join(', ');
    return { base, fields };
}

export function readPerson(element, label) {
    return readSections(element, label, { appearance: undefined, outfit: undefined, action: undefined });
}

export function readScene(element, label) {
    const result = readSections(element, label, {
        scene: undefined, camera: undefined, layout: undefined, environment: undefined, lighting: undefined,
    });
    if (result.fields?.scene === '') throw new Error(label + '的 scene 画面描述为空，请检查日志');
    return result;
}
