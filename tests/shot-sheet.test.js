import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { compilePrompt, planXml, parsePlan } from '../src/prompt.js';
import { exportPreset, importPresets } from '../src/presets.js';

const story = { lines: [{ text: '站长把信递到我面前。' }] };
const fields = ['定格瞬间', '机位纵深', '入镜人物', '人数标签', '动作归属', '环境光线'];

for (const povEnabled of [false, true]) {
    test('the six-field example precedes the matching image even with thinking off, POV=' + povEnabled, () => {
        const settings = { ...initSettings({}), thinking: 'disabled', povEnabled, povName: '小林' };
        const { messages } = compilePrompt(settings, story);
        const system = messages[0].content;
        const sheet = system.match(/<images>\s*<image_think>([\s\S]*?)<\/image_think>\s*<image>/)?.[1];
        assert.ok(sheet);
        assert.deepEqual(sheet.trim().split('\n').filter(s => !/^\d+｜/.test(s)).map(s => s.split('：')[0]), fields);
        assert.match(sheet, povEnabled ? /我只露出接信的手/ : /旅客拿着信递出/);
        assert.match(messages.at(-1).content, /逐镜填写六项/);
        settings.thinking = 'max';
        assert.deepEqual(compilePrompt(settings, story).messages, messages);
    });
}

test('old presets opt in by default and the fixed switch survives export and import', () => {
    const settings = initSettings({});
    const preset = settings.presets[0];
    delete preset.fixed.shotSheet;
    const text = () => compilePrompt(settings, story).messages.map(m => m.content).join('\n');
    assert.match(text(), /image_think/);
    preset.fixed.shotSheet = false;
    settings.presets = importPresets(exportPreset(preset));
    assert.equal(settings.presets[0].fixed.shotSheet, false);
    for (const povEnabled of [false, true]) {
        Object.assign(settings, { povEnabled, povName: '小林' });
        assert.doesNotMatch(text(), /image_think|逐镜检查表/);
        assert.match(text(), /<images><image>/);
    }
});

test('only formal image nodes reach XML parsing, even with noisy notes or multiple shots', () => {
    const one = '<image><paragraph>1</paragraph></image>';
    const two = '<image><paragraph>2</paragraph></image>';
    const notes = '<image_think>图外资料 A & B < 5 <paragraph>3</paragraph></image_think>';
    const old = '<images>' + one + two + '</images>';
    const raw = '<think>ignore</think><images>' + notes + one + notes + two + '</images>';
    assert.equal(planXml(raw), old);
    assert.equal(planXml(old), old);
    assert.equal(planXml('<images><image_think/>' + one + two + '</images>'), old);
    assert.equal(planXml('<images>' + one + notes + two + '</images>'), old);
    assert.deepEqual(parsePlan('<images/>', [], 5, [], { name: '小林' }), []);
    assert.throws(() => planXml('<images><image_think>未完成' + one + '</images>'), /未闭合/);
    assert.throws(() => planXml('<images><image_think>未完成' + one + notes + two + '</images>'), /不匹配/);
});

test('the example itself carries each row and its grouped count into XML before any plugin correction', () => {
    const lines = [{ text: '齐云和站长、旅客一起走上站台。' }];
    const profiles = ['齐云', '站长', '旅客'].map(name => ({ name, keywords: [name], dna: 'girl' }));
    for (const [povType, count] of [['boy', '2girls, 1boy'], ['girl', '3girls'], ['other', '2girls, 1other'], [null, '2girls']]) {
        const settings = { ...initSettings({}), povEnabled: !!povType, povName: '齐云', povType, profiles };
        const before = structuredClone(settings);
        const system = compilePrompt(settings, { lines }).messages[0].content;
        assert.deepEqual(settings, before);
        const example = system.match(/<images>\s*<image_think>([\s\S]*?)<\/image_think>\s*(<image>[\s\S]*?<\/image>)/);
        const [, sheet, xml] = example;
        const rows = sheet.match(/^\d+｜.+$/gm);
        assert.equal(rows.length, povType ? 3 : 2);
        assert.equal(sheet.match(/人数标签：(.+)/)[1], count);
        assert.ok(xml.includes('<scene_composition>' + (povType ? 'pov, ' : '') + count + ', '));
        assert.equal(xml.match(/<character_\d+>/g).length, rows.length);
        for (const row of rows) {
            const [n, who, type] = row.split('｜');
            const body = xml.split('<character_' + n + '>')[1].split('</character_' + n + '>')[0];
            assert.ok(body.includes('<prompt>' + type + ', '));
            if (who.includes('viewer')) {
                assert.equal(type, povType);
                assert.match(body, /<viewer>true<\/viewer>/);
                assert.doesNotMatch(body, /<profile>|<visible>/);
            } else {
                const [, id, visibility] = who.match(/(C\d+) visible=(.+)/);
                assert.ok(body.includes('<profile>' + id + '</profile><visible>' + visibility + '</visible>'));
            }
        }
        if (povType) {
            assert.doesNotMatch(example[0], /\bC1\b/);
            assert.match(sheet, /1｜站长 C2 visible=all/);
            assert.match(sheet, /3｜旅客 C3 visible=identity,hair/);
        }
    }
});

test('unregistered actors in the demonstration stay free of invented profile references', () => {
    const settings = { ...initSettings({}), povEnabled: true, povName: '小林' };
    const system = compilePrompt(settings, story).messages[0].content;
    assert.equal(system.match(/无档案｜girl/g).length, 2);
    assert.doesNotMatch(system, /<profile>|<visible>|visible=/);
    assert.match(system, /纯旁观.*pov, 2girls/);
});
