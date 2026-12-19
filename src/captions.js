const key = value => value.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');

// Keep weighted spans, grouped tags and literal lettering intact.
export function captionTags(input) {
    const parts = [];
    let start = 0, depth = 0, weighted = false;
    for (let i = 0; i < input.length; i++) {
        if (input[i] === '\\') { i++; continue; }
        if (input.startsWith('::', i)) { weighted = !weighted; i++; continue; }
        if ('([{'.includes(input[i])) depth++;
        if (')]}'.includes(input[i])) depth = Math.max(0, depth - 1);
        if (depth || weighted || !',，'.includes(input[i])) continue;
        const item = input.slice(start, i).trim();
        if (/^text\s*:/i.test(item)) break;
        if (item) parts.push(item);
        start = i + 1;
    }
    const last = input.slice(start).trim();
    if (last) parts.push(last);
    return parts;
}

export function uniqueTags(tags) {
    const seen = new Set();
    return tags.filter(tag => {
        const id = key(tag);
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
    });
}

export function characterCaption(tags) {
    const unique = uniqueTags(tags);
    const keys = new Set(unique.map(key));
    return unique.filter(tag => !(key(tag) === 'female' && keys.has('girl')) &&
        !(key(tag) === 'male' && keys.has('boy'))).join(', ');
}

export function sceneCaption(scene, action = '', style = '') {
    const tags = uniqueTags(captionTags(scene));
    const heads = [], rest = [];
    let count = 0;
    for (const tag of tags) {
        const match = key(tag).match(/^(\d+)\s*(?:girl|boy|other)s?$/);
        if (match) count += Number(match[1]);
    }
    const prefix = [];
    for (const tag of tags) {
        const id = key(tag);
        if (id === 'nsfw') { prefix.unshift(tag); continue; }
        if (id === 'guro') { prefix.push(tag); continue; }
        const total = id.match(/^(\d+)\s*people$/);
        if (total && count === Number(total[1])) continue;
        if (id === 'solo' && count > 1) continue;
        if (/^(?:solo|\d+\s*(?:(?:girl|boy|other)s?|people))$/.test(id)) heads.push(tag);
        else rest.push(tag);
    }
    // A separate main_action is optional for imported and older XML templates.
    const styleTags = captionTags(style);
    const intro = prefix.length ? [...prefix, ...heads, ...styleTags] : [...styleTags, ...heads];
    const event = rest.length ? action.trim().replace(/([a-z]{2,})\.$/i, '$1') : action.trim();
    return uniqueTags([...intro, event, ...rest]).join(', ');
}

// These wrappers are literal text in the existing character caption. No
// extra NovelAI parameters, and no re-tokenizing commas inside an action.
export function layeredCaption(base, { appearance, outfit, action }) {
    const parts = [base];
    if (appearance) parts.push(`<appearance>${appearance}</appearance>`);
    if (outfit) parts.push(`<outfit>${outfit}</outfit>`);
    if (action) parts.push(`<action>${action}</action>`);
    return parts.join(', ');
}

function characterText(prompt, keepTags) {
    if (keepTags !== false) return prompt;
    return prompt.replace(/<(appearance|outfit|action)>([\s\S]*?)<\/\1>/g, '$2');
}

// Shared by the analysis preview and generation, without creating a seed or
// retaining the connection settings in the log.
export function novelCaptions(config, shot) {
    return {
        input: sceneCaption(shot.scene, '', config.style),
        negative: config.negative.trim(),
        characters: shot.characters.map(({ prompt, uc }) => ({ prompt: characterText(prompt, config.characterXml), uc: uc || '' })),
    };
}
