const key = value => value.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');

// A saved scene is tokenized again when applying the current style. Treat
// each complete section as one token, including any commas inside it.
const sceneSection = /^<(scene|main_action|camera|layout|environment|lighting)>/;

// Keep weighted spans, grouped tags and literal lettering intact.
export function captionTags(input) {
    const parts = [];
    let start = 0, depth = 0, weighted = false;
    for (let i = 0; i < input.length; i++) {
        if (input[i] === '\\') { i++; continue; }
        if (input[i] === '<') {
            const name = sceneSection.exec(input.slice(i))?.[1];
            if (name) {
                const close = '</' + name + '>';
                const end = input.indexOf(close, i + name.length + 2);
                if (end !== -1) { i = end + close.length - 1; continue; }
            }
        }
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

export function sceneCaption(scene, action = '', style = '', keepTags = true) {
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
    const parts = uniqueTags([...intro, event, ...rest]);
    if (keepTags !== false) return parts.join(', ');
    return parts.map(part => {
        const name = sceneSection.exec(part)?.[1];
        return name && part.endsWith('</' + name + '>') ? part.slice(name.length + 2, -name.length - 3) : part;
    }).join(', ');
}

// Leave global tags and final lettering outside the descriptive sections.
// Flat scenes from older presets retain the original action/tag ordering.
export function layeredScene(base, main, fields) {
    if (!fields) return sceneCaption(base, main);
    const tags = captionTags(base);
    const lettering = /^text\s*:/i.test(tags.at(-1)) ? tags.pop() : '';
    // A complete scene supersedes the split action/layout of older templates.
    const { scene, camera, environment, lighting } = fields;
    const parts = scene ? { scene, camera, environment, lighting } : { main_action: main, ...fields };
    for (const [name, value] of Object.entries(parts)) {
        if (value) tags.push(`<${name}>${value}</${name}>`);
    }
    if (lettering) tags.push(lettering);
    return sceneCaption(tags.join(', '));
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
        input: sceneCaption(shot.scene, '', config.style, config.sceneXml),
        negative: config.negative.trim(),
        characters: shot.characters.map(({ prompt, uc }) => ({ prompt: characterText(prompt, config.characterXml), uc: uc || '' })),
    };
}
