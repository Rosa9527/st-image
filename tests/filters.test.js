import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileRule } from '../src/filters.js';
import { initSettings } from '../src/settings.js';
import { insertShots, prepareStory, storyContext, storyLines, strip } from '../src/story.js';
import { matchProfiles } from '../src/profiles.js';
import { compilePrompt } from '../src/prompt.js';
import { entry } from '../src/presets.js';

const rule = (pattern, replacement = '', scope = 'all') => ({ pattern, replacement, scope, flags: 'g', enabled: true });
const profile = (name, dna, enabled) => ({ name, dna, enabled, keywords: [name] });

test('profiles stay eligible by default and disabled entries do not take up references', () => {
    const profiles = [profile('冬', 'snow white hair', false), profile('春', 'blue eyes'), profile('夏', 'dark hair', true)];
    const lines = [{ text: '春夏秋冬' }];
    const matched = matchProfiles(profiles, lines);
    assert.deepEqual(matched.map(p => [p.name, p.ref]), [['春', 'C1'], ['夏', 'C2']]);
    const { messages } = compilePrompt({ ...initSettings({}), profiles }, { lines });
    assert(!JSON.stringify(messages).includes('snow white hair'));
    profiles[0].enabled = true;
    assert.equal(matchProfiles(profiles, lines).length, 3);
});

test('planning handles multiple, nested, case-insensitive, multiline and unfinished blocks', () => {
    const plot = '甲<PLANNING type="notes">a\n<planning>b</planning>c</planning>乙<planning>d</planning>丙\n丁<planning>e';
    assert.deepEqual(storyLines(plot).map(l => l.text), ['甲乙丙', '丁']);
    assert.equal(storyLines('<planning>全部隐藏</planning>').length, 0);
    assert.equal(storyLines('<planning>保留</planning>', { hidePlanning: false })[0].text, '保留');
    assert.equal(storyLines('<planning/>保留')[0].text, '保留');
});

test('bbs_end timestamps stay out of the plot, player input and history without moving illustration anchors', async () => {
    const footer = '<bbs_end>2023/9/12 08:45</bbs_end>';
    const mes = '她拉开门。\r\n' + footer;
    const config = initSettings({});
    config.depth = 1;
    const story = await prepareStory([{ name: 'A', mes }, { is_user: true, mes }, { mes }], 2, config);
    assert.deepEqual(story, {
        history: 'A：她拉开门。', user: '她拉开门。', lines: [{ text: '她拉开门。', end: 5 }],
    });
    assert.doesNotMatch(JSON.stringify(compilePrompt(config, story).messages), /bbs_end|2023\/9\/12|08:45/);
    const marked = insertShots(mes, story.lines, [{ index: 0, id: crypto.randomUUID(), scene: 'door', characters: [] }]);
    assert.match(marked, /^她拉开门。\n\n<image>/);
    assert.equal(strip(marked), mes);
    assert.deepEqual(storyLines(footer), []);
});

test('only complete bbs_end blocks are hidden, independently of planning and custom tag stripping', () => {
    const plot = '<BBS_END id="1">时间\n<bbs_end>日期</bbs_end>尾注</BBS_END>甲<bbs_end>乙</bbs_end>丙';
    const config = { hidePlanning: false, regexRules: [rule('<[^>]+>')] };
    assert.deepEqual(storyLines(plot, config), [{ text: '甲丙', end: plot.length }]);
    const text = '<b>正文</b>\n<bbs_end-note>旁注</bbs_end-note>\n<bbs_end/>下文\n<bbs_end>未闭合';
    assert.deepEqual(storyLines(text).map(l => l.text), ['正文', '旁注', '下文', '未闭合']);
});

test('the same filters apply before profile and preset triggers and to the full LLM context', async () => {
    const config = initSettings({});
    config.profiles = [profile('小红', 'unique scar'), profile('小蓝', 'jade hair')];
    config.presets[0].entries.push(entry({ content: 'secret rule', triggerMode: 'trigger', triggerWords: '小红' }));
    config.regexRules.push(rule('旁注：.*', '', 'context'), rule('旅客', '小蓝', 'plot'));
    const chat = [
        { name: 'A', mes: '<planning>secret1</planning>旅客醒来。旁注：secret2' },
        { name: 'B', is_user: true, mes: '去码头。<planning>secret3</planning>旁注：secret4' },
        { name: 'A', mes: '旅客出发。<planning>小红</planning>' },
    ];
    const story = await prepareStory(chat, 2, config);
    assert.equal(story.history, 'A：旅客醒来。');
    assert.equal(story.user, '去码头。');
    assert.equal(story.lines[0].text, '小蓝出发。');
    const { messages, profiles } = compilePrompt(config, story);
    assert.deepEqual(profiles.map(p => p.name), ['小蓝']);
    assert.doesNotMatch(JSON.stringify(messages), /secret|planning|unique scar|小红/);
    assert.match(chat[2].mes, /小红/);
});

test('ordered edits preserve original offsets across length changes, emoji, CRLF and multiline matches', () => {
    const original = '🌊<planning>第一段\n忽略</planning>小船。<extra>不要</extra>\r\n夜雨到港。';
    const config = { regexRules: [
        rule('<extra>[\\s\\S]*?</extra>'), rule('小(船)', '出海的$1'), rule('出海的', '巨大的白色'),
        rule('到港。', '停靠'), { ...rule('夜雨'), enabled: false },
    ] };
    const { lines } = storyContext([{ mes: original }], 0, 0, config);
    assert.deepEqual(lines, [
        { text: '🌊巨大的白色船。', end: original.indexOf('<extra>') },
        { text: '夜雨停靠', end: original.length },
    ]);
    const shots = lines.map((_, index) => ({ index, id: crypto.randomUUID(), scene: 'harbor', characters: [] }));
    const marked = insertShots(original, lines, shots);
    assert.match(marked, /小船。\n\n<image>/);
    assert.match(marked, /夜雨到港。\n\n<image>/);
    assert.equal(strip(marked), original);
});

test('flags, capture groups, invalid expressions and disabled planning survive settings reload', () => {
    const store = { stImage: { version: 4, profiles: [] } };
    const settings = initSettings(store);
    assert.equal(settings.hidePlanning, true);
    settings.hidePlanning = false;
    settings.regexRules.push(rule('/(?<name>rain)/i', '$<name> / $1 / $& / $$'));
    assert.equal(storyLines('<planning>RAIN rain</planning>', initSettings(store))[0].text, 'RAIN / RAIN / RAIN / $ rain');
    assert.throws(() => compileRule(rule('[')), /无效/);
    assert.throws(() => compileRule(rule('/abc/gg')), /无效/);
    assert.throws(() => compileRule(rule('')), /表达式/);
});

test('filter failure aborts the request and terminates the worker', async t => {
    const original = globalThis.Worker;
    let stopped = false;
    t.after(() => {
        if (original === undefined) delete globalThis.Worker;
        else globalThis.Worker = original;
    });
    globalThis.Worker = class {
        postMessage(data) {
            assert.deepEqual(Object.keys(data.options).sort(), ['hidePlanning', 'regexRules']);
            this.onerror();
        }
        terminate() { stopped = true; }
    };
    await assert.rejects(prepareStory([{ mes: 'do not send' }], 0, { regexRules: [rule('do')] }), /无法加载/);
    assert(stopped);
});
