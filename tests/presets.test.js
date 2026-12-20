import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { activeEntries, entry, exportPreset, importPresets, preset, uniqueName } from '../src/presets.js';
import { compilePrompt } from '../src/prompt.js';

const story = { history: '旧楼层', user: '玩家消息', lines: [{ text: '小雾站在雨夜的车站' }] };
const config = () => ({
    ...initSettings({}), notes: '多拍远景', cast: '常驻内容',
    profiles: [{ name: '林雾', keywords: ['小雾'], dna: 'bright amber eyes' }],
});
const text = settings => compilePrompt(settings, story).messages.map(m => m.content).join('\n');

test('built-in rules can be turned off independently without changing a new preset', () => {
    const settings = config();
    const entries = settings.presets[0].entries;
    assert.equal(entries.length, 15);
    entries.find(e => e.name.startsWith('同人角色')).enabled = false;
    assert(!text(settings).includes('character name (work title)'));
    assert(text(settings).includes('distinct double eyelids'));
    assert(text(config()).includes('character name (work title)'));
});

test('fixed switches gate both inline and automatic injection, including profile binding', () => {
    for (const content of ['{{上下文}} {{角色启用列表}} {{正文}} {{用户需求}}', '手写指令']) {
        const settings = config();
        settings.presets[0] = preset('测试', [{ content }]);
        const on = text(settings);
        for (const str of ['旧楼层', '玩家消息', '常驻内容', 'bright amber eyes', '多拍远景', '[P1] 小雾站在雨夜的车站']) {
            assert.equal(on.split(str).length, 2, str);
        }
        settings.presets[0].fixed = { context: false, cast: false, notes: false };
        assert.deepEqual(compilePrompt(settings, story).profiles, []);
        const off = text(settings);
        assert.doesNotMatch(off, /旧楼层|玩家消息|常驻内容|bright amber eyes|多拍远景|matched_profiles/);
        assert.match(off, /\[P1\] 小雾站在雨夜的车站/);
        assert.match(off, /本轮上限 5 张/);
        assert.match(off, /<images>/);
    }
});

test('keyword groups need one match each in the current plot, only for enabled entries', () => {
    const rule = entry({ content: '天气', triggerMode: 'trigger', triggerWords: '晴天、雨夜', andTriggerWords: '车站,street' });
    assert.equal(activeEntries([rule], story.lines).length, 1);
    assert.equal(activeEntries([rule], [{ text: '晴天　ＳＴＲＥＥＴ' }]).length, 1);
    for (const text of ['雨夜', '仅有车站', '无']) assert.equal(activeEntries([rule], [{ text }]).length, 0);
    rule.enabled = false;
    assert.equal(activeEntries([rule], story.lines).length, 0);
});

test('message roles and ordering survive import, adjacent roles merge, disabled macros do not suppress the plot', () => {
    const settings = config();
    settings.presets = importPresets({ 示例: { entries: [
        { role: 'system', content: '规则A' }, { role: 'system', content: '规则B' },
        { role: 'user', content: '例子' }, { role: 'assistant', content: '示范输出' },
        { role: 'user', content: '不应出现 {{正文}}', enabled: 'false' },
        { role: 'user', content: '未触发 {{正文}}', triggerMode: 'trigger', triggerWords: '玩家消息' },
    ] } });
    const { messages } = compilePrompt(settings, story);
    assert.deepEqual(messages.map(m => m.role), ['system', 'user', 'assistant', 'user']);
    assert.match(messages[0].content, /^规则A\n\n规则B/);
    assert.equal(messages[2].content, '示范输出');
    assert.match(messages[3].content, /<Original_Plot>/);
    assert.doesNotMatch(text(settings), /不应出现|未触发/);
});

test('multiple named imports, disabled entries, trigger fields and switch state round trip without settings', () => {
    const items = importPresets({ context_presets: {
        a: { entries: [{ name: '例子', enabled: false, role: 'assistant', content: 'text',
            triggerMode: 'trigger', triggerWords: '甲,乙', andTriggerWords: '丙' }], fixed: { cast: false } },
        b: { entries: [{ content: '示例' }] },
    } });
    assert.deepEqual(items.map(p => p.name), ['a', 'b']);
    assert.equal(uniqueName(items, 'a'), 'a (2)');
    const saved = exportPreset({ ...items[0], llmKey: 'secret', profiles: [1] });
    assert(!JSON.stringify(saved).includes('secret'));
    assert(!Object.hasOwn(saved, 'profiles'));
    assert.deepEqual(importPresets(saved)[0], items[0]);
    assert.throws(() => importPresets({ entries: [null] }));
    assert.throws(() => importPresets({ entries: [{ content: {} }] }));
    assert.deepEqual(importPresets(exportPreset(preset('空白', []))), [preset('空白', [])]);
});

test('v0.4 custom prompt remains selected and intact after upgrade and reload', () => {
    const old = { ...config(), version: 3, preset: '  我写的规则 {{正文}}  ' };
    delete old.presets;
    const store = { stImage: old };
    const next = initSettings(store);
    assert.equal(next.presets.length, 2);
    assert.equal(next.presets[next.presetIndex].entries[0].content, '  我写的规则 {{正文}}  ');
    assert.match(text(next), /我写的规则 \[P1\]/);
    assert.equal(initSettings(store).presets.length, 2);
});
