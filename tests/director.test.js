import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionTags, sceneCaption } from '../src/captions.js';
import { bindDNA, exampleDNA } from '../src/profiles.js';
import { initSettings } from '../src/settings.js';
import { storyContext } from '../src/story.js';
import { compilePrompt, perspectiveGuidance } from '../src/prompt.js';
import { novelRequest } from '../src/providers.js';

const profiles = [
    { ref: 'C1', kind: 'original', dna: exampleDNA },
    { ref: 'C2', kind: 'original', dna: { identity: 'boy', eyes: 'gray eyes', hair: 'black hair' } },
];

test('director reserves the key event, gives action a separate field and shows both roles', () => {
    const settings = initSettings({});
    settings.profiles = profiles.map((p, i) => ({ ...p, name: '甲乙'[i], keywords: ['甲乙'[i]] }));
    const { messages } = compilePrompt(settings, { lines: [{ text: '甲乙一起抬起了木箱。' }] });
    const system = messages[0].content;
    assert.doesNotMatch(system, /用握紧的手/);
    assert.match(system, /只有一张/);
    assert.match(system, /<main_action>.*<\/main_action>/);
    assert.match(system, /<profile>C1<\/profile><visible>identity,hair/);
    assert.match(system, /<profile>C2<\/profile><visible>all/);
    assert.match(system, /nsfw/);
});

test('independent visibility removes hidden facial DNA and exact duplicates while retaining actions', () => {
    const first = bindDNA(profiles, 'C1', 'girl, female, dark brown eyes, passing a letter, passing a letter', 'identity,hair');
    const second = bindDNA(profiles, 'C2', 'boy, male, taking a letter', 'all');
    assert.equal(first, exampleDNA.identity + ', ' + exampleDNA.hair + ', passing a letter');
    assert.equal(second, 'boy, gray eyes, black hair, taking a letter');
    assert.equal(bindDNA(profiles, 'C1', 'girl, pointing', 'none'), 'girl, pointing');
    assert.equal(bindDNA(profiles, '', 'girl, female, waving, waving'), 'girl, waving');
    assert.equal(bindDNA(profiles, 'C2', 'boy, facing forward'), 'boy, gray eyes, black hair, facing forward');
});

test('older captions infer only explicit per-person angles and preserve fan tags and legacy hair', () => {
    const old = [
        { ref: 'C1', kind: 'fan', dna: { tag: 'traveler (long journey)', traits: 'green eyes, silver hair' } },
        { ref: 'C2', dna: 'brown hair, blue eyes, short nose' },
    ];
    assert.equal(bindDNA(old, 'C1', 'girl, back to viewer'), 'girl, traveler (long journey), silver hair, back to viewer');
    assert.equal(bindDNA(old, 'C2', 'boy, turning', 'hair'), 'boy, brown hair, turning');
    assert.equal(bindDNA(old, 'C2', 'boy, hands only'), 'boy, hands only');
});

test('NAI receives the event exactly once with consistent counts, classification and fixed style', () => {
    const action = 'Two porters lift a crate together';
    const scene = sceneCaption('2people, 1girl, 1boy, solo, pier, pier, best quality, nsfw', action);
    const config = { ...initSettings({}), style: 'best quality, watercolor' };
    const req = novelRequest(config, { scene, characters: [] });
    assert.equal(req.input, 'nsfw, 1girl, 1boy, best quality, watercolor, Two porters lift a crate together, pier');
    assert.equal(req.parameters.v4_prompt.caption.base_caption, req.input);
    assert.equal(sceneCaption('1girl, solo, walking', 'walking'), '1girl, solo, walking');
    assert.equal(sceneCaption('2people, pier'), '2people, pier');
});

test('caption normalization respects grouped tags, weighted tags and lettering', () => {
    assert.deepEqual(captionTags('1girl, 1.2::fog, rain::, {city, city}, Text: Yes, yes, yes'),
        ['1girl', '1.2::fog, rain::', '{city, city}', 'Text: Yes, yes, yes']);
});

test('upgrading a customized preset retains every setting and only adds the new preset once', () => {
    const settings = initSettings({});
    settings.version = 4;
    const changed = settings.presets[0];
    changed.name = '内置分镜 · V5 Full';
    changed.entries.length = 11;
    changed.entries[0].content = '我编辑过的规则';
    changed.fixed.context = false;
    const snapshot = structuredClone(changed);
    const store = { stImage: settings };
    const upgraded = initSettings(store);
    assert.equal(upgraded.presetIndex, 0);
    assert.deepEqual(upgraded.presets[0], snapshot);
    assert.match(upgraded.presets[1].name, /2\.1/);
    assert.equal(initSettings(store).presets.length, 2);
});

test('the experimental rule is present once without any keywords, unless switched off', () => {
    const settings = initSettings({});
    const rule = settings.presets[0].entries.find(e => e.name === '子宫透视 · 实验');
    assert.equal(rule.triggerMode, 'always');
    assert.equal(rule.triggerWords, '');
    const plan = mes => compilePrompt(settings, storyContext([{ mes }], 0, 0, settings));
    for (const text of ['车站已关门。', '内射']) {
        const result = plan(text);
        assert(result.active.includes(rule));
        assert.equal(result.messages[0].content.split('x-ray, uterus').length, 2);
        assert(!result.messages[1].content.includes('x-ray'));
    }
    rule.enabled = false;
    assert(!plan('内射').messages[0].content.includes('x-ray'));
});

test('v0.8.0 upgrade preserves switches and user changes, with no duplicate experimental rule', () => {
    const old = initSettings({}).presets[0];
    old.name = '内置分镜 · V5 Full 2.0';
    old.entries = old.entries.filter(e => e.name !== '子宫透视 · 实验');
    old.fixed.context = false;
    const custom = structuredClone(old);
    custom.entries[0].content = '自定义规则';
    const store = { stImage: { version: 5, presets: [custom, old], presetIndex: 0 } };
    const upgraded = initSettings(store);
    assert.equal(upgraded.presetIndex, 0);
    assert.equal(upgraded.presets[0].entries[0].content, '自定义规则');
    assert.equal(upgraded.presets[0].entries.length, 14);
    assert.equal(upgraded.presets[1].fixed.context, false);
    assert.equal(upgraded.presets[1].entries.length, 15);
    assert.equal(initSettings(store).presets.length, 2);
});

test('v0.8.1 updates the old rule in place without resetting switches or custom triggers', () => {
    const settings = initSettings({});
    settings.version = 6;
    const rules = settings.presets[0].entries;
    const original = rules.find(e => e.name === '子宫透视 · 实验');
    Object.assign(original, {
        content: '仅用于明确为成年人、双方自愿的非写实插画。' + perspectiveGuidance,
        triggerMode: 'trigger', triggerWords: '体内射精, 體內射精, 内射, 內射, 射在体内, 射入体内, 射进体内, 射在體內, 射入體內, 射進體內, creampie, internal ejaculation', enabled: false,
    });
    const custom = { ...original, triggerWords: '自定义' };
    const edited = { ...original, content: '自定义说明' };
    rules.push(custom, edited);
    const store = { stImage: settings };
    const next = initSettings(store);
    assert.equal(original.enabled, false);
    assert.equal(original.triggerMode, 'always');
    assert.equal(original.triggerWords, '');
    assert.equal(custom.triggerMode, 'trigger');
    assert.equal(custom.triggerWords, '自定义');
    assert.equal(edited.content, '自定义说明');
    assert.equal(edited.triggerMode, 'trigger');
    assert.equal(next.presets.length, 1);
    assert.equal(initSettings(store).presets[0].entries.length, 17);
});

test('v0.9.1 refreshes only exact shipped wording and preserves edits and disabled entries', () => {
    const settings = initSettings({});
    settings.version = 8;
    const original = structuredClone(settings.presets[0]);
    const rules = settings.presets[0].entries;
    for (const rule of rules) {
        rule.content = rule.content.replace('性行为如果是当前事件', '成年人之间的性行为如果是当前事件');
        if (rule.name === '子宫透视 · 实验') rule.content = '仅用于明确为成年人、双方自愿的非写实插画。' + rule.content;
    }
    const copy = structuredClone(settings.presets[0]);
    copy.name = '自定义';
    copy.entries.forEach(rule => { rule.content += ' 我的调整'; });
    const edited = structuredClone(copy);
    settings.presets.push(copy);
    const store = { stImage: settings };
    for (const item of [original, settings.presets[0]]) {
        item.entries.find(e => e.name === '子宫透视 · 实验').enabled = false;
    }
    const updated = initSettings(store);
    assert.deepEqual(updated.presets, [original, edited]);
    assert.equal(updated.version, 10);
    for (const povEnabled of [true, false]) {
        const { messages } = compilePrompt({ ...updated, povEnabled, povName: '林雾' }, { lines: [{ text: '林雾走上站台。' }] });
        assert.match(messages[0].content, /。性行为如果是当前事件/);
        assert.doesNotMatch(messages[0].content, /成年/);
    }
});

test('v0.9.2 removes only the shipped preamble in both modes and preserves user edits', () => {
    const settings = initSettings({});
    settings.version = 9;
    const rules = settings.presets[0].entries;
    const rule = rules.find(e => e.name === '子宫透视 · 实验');
    const expected = rule.content;
    const old = '仅用于双方均为成人且自愿的非写实插画。' + expected;
    rule.content = old;
    const copy = structuredClone(settings.presets[0]);
    const edited = copy.entries.find(e => e.name === rule.name);
    edited.content += '自定义';
    settings.presets.push(copy);
    const store = { stImage: settings };
    const updated = initSettings(store);
    assert.equal(rule.content, expected);
    assert.equal(edited.content, old + '自定义');
    for (const povEnabled of [true, false]) {
        const { messages } = compilePrompt({ ...updated, povEnabled, povName: '林雾' }, { lines: [{ text: '林雾走上站台。' }] });
        assert(messages[0].content.includes(expected));
        assert(!messages[0].content.includes(old));
    }
    rule.content = old;
    initSettings(store);
    assert.equal(rule.content, old);
});
