// All indices are UTF-16 offsets, matching String.slice and RegExp.exec.
function* hiddenBlocks(text, tags, hideUnclosed = false) {
    let start = 0;
    let depth = 0;
    for (const token of text.matchAll(tags)) {
        if (token[1]) {
            if (depth && --depth === 0) yield [start, token.index + token[0].length, ''];
        } else if (!/\/\s*>$/.test(token[0])) {
            if (!depth) start = token.index;
            depth++;
        }
    }
    if (depth && hideUnclosed) yield [start, text.length, ''];
}

export function compileRule(rule) {
    let pattern = rule.pattern;
    let flags = rule.flags ?? 'g';
    const literal = /^\/([\s\S]*)\/([a-z]*)$/i.exec(pattern);
    if (literal) [, pattern, flags] = literal;
    if (!pattern?.trim()) throw new Error('请填写正则表达式');
    if (!/^[gimsu]*$/.test(flags)) throw new Error('标志仅支持 g、i、m、s、u');
    try { return new RegExp(pattern, flags); }
    catch (e) { throw new Error('正则表达式无效 · ' + e.message); }
}

function* replacements(text, rule) {
    const regex = compileRule(rule);
    const first = !regex.global && regex.exec(text);
    const matches = regex.global ? text.matchAll(regex) : first ? [first] : [];
    for (const match of matches) {
        const replacement = (rule.replacement ?? '').replace(/\$(\$|&|[1-9]\d?|<[^>]+>)/g, (raw, key) => {
            if (key === '$') return '$';
            if (key === '&') return match[0];
            if (key[0] === '<') return match.groups ? match.groups[key.slice(1, -1)] ?? '' : raw;
            return Number(key) < match.length ? match[Number(key)] ?? '' : raw;
        });
        yield [match.index, match.index + match[0].length, replacement];
    }
}

// Carry an original end offset for each surviving character. Replacement text
// anchors to the end of the match, including when it adds new lines.
function rewrite(source, edits) {
    let cursor = 0;
    let text = '';
    let ends;
    const origin = end => source.ends ? source.ends[end] : end;
    function keep(end) {
        text += source.text.slice(cursor, end);
        for (let i = cursor + 1; i <= end; i++) ends.push(origin(i));
    }
    for (const [start, end, replacement] of edits) {
        ends ??= [0];
        keep(start);
        if (text.length + replacement.length > source.text.length + 500000) throw new Error('正则替换结果过长');
        text += replacement;
        for (let i = 0; i < replacement.length; i++) ends.push(origin(end));
        cursor = end;
    }
    if (!ends) return source;
    keep(source.text.length);
    return { text, ends };
}

export function filterText(text, options = {}, scope = 'plot') {
    let source = { text };
    if (options.hidePlanning !== false) {
        source = rewrite(source, hiddenBlocks(text, /<(\/?)planning(?=[\s/>])[^>]*>/gi, true));
    }
    // Remove complete footers before a custom rule can strip their delimiters.
    source = rewrite(source, hiddenBlocks(source.text, /<(\/?)bbs_end(?=[\s/>])[^>]*>/gi));
    for (const rule of options.regexRules ?? []) {
        if (rule.enabled === false || (rule.scope && rule.scope !== 'all' && rule.scope !== scope)) continue;
        source = rewrite(source, replacements(source.text, rule));
    }
    return source;
}
