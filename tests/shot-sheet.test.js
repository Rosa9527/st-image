import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { compilePrompt, planXml, parsePlan } from '../src/prompt.js';
import { exportPreset, importPresets } from '../src/presets.js';

const story = { lines: [{ text: '站长把信递到我面前。' }] };
const fields = ['定格瞬间', '机位纵深', '光影范围', '画框边界', '场地物件', '清晰范围'];

for (const povEnabled of [false, true]) {
    test('the scene, viewer, cast and summary precede the matching image even with thinking off, POV=' + povEnabled, () => {
        const settings = { ...initSettings({}), thinking: 'disabled', povEnabled, povName: '小林' };
        const { messages } = compilePrompt(settings, story);
        const system = messages[0].content;
        const sheet = system.match(/<images>\s*<shot_plan>[\s\S]*?<\/shot_plan>\s*<image_think>([\s\S]*?)<\/image_think>\s*<image>/)?.[1];
        assert.ok(sheet);
        const sections = [...sheet.matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)];
        const names = ['shot_design', 'person_1', 'person_2', 'shot_summary'];
        if (povEnabled) {
            names.splice(1, 0, 'viewer_frame');
            names.splice(-1, 0, 'person_3');
        }
        assert.deepEqual(sections.map(m => m[1]), names);
        assert.deepEqual(sections[0][2].trim().split('\n').map(s => s.split('：')[0]), fields);
        assert.match(sections.at(-1)[2], /人数标签：.+\n接触关系：.+\n画面称呼：.+\n整体画面：.+\n补充信息：.+/);
        assert.match(sheet, /姿态：.+\n手部：.+\n互动：.+\n表情视线：/);
        assert.match(sheet, povEnabled ? /我只露出接信的手/ : /The traveler in navy stands on the left/);
        assert.match(messages.at(-1).content, /image_think → image.+shot_design.+person_N.+shot_summary/);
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
        assert.doesNotMatch(text(), /image_think|逐镜检查表|分镜设计稿|shot_design|viewer_frame|person_\d|shot_summary/);
        assert.match(text(), /<images>\s*<shot_plan>[\s\S]*?<\/shot_plan>\s*<image>/);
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
    const malformedSummary = '<image_think></shot_summary>画面称呼：1 the traveler</shot_summary></image_think>';
    assert.equal(planXml('<images>' + malformedSummary + one + two + '</images>'), old);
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
        const example = system.match(/<images>\s*<shot_plan>[\s\S]*?<\/shot_plan>\s*<image_think>([\s\S]*?)<\/image_think>\s*(<image>[\s\S]*?<\/image>)/);
        const [, sheet, xml] = example;
        const rows = sheet.match(/^\d+｜.+$/gm);
        assert.equal(rows.length, povType ? 3 : 2);
        const [groups, total] = sheet.match(/人数标签：(.+)/)[1].split(' → ');
        const expected = { boy: 'girl[1,3] boy[2]', girl: 'girl[1,2,3]', other: 'girl[1,3] other[2]' };
        assert.equal(groups, expected[povType] ?? 'girl[1,2]');
        assert.equal(total, count);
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
    assert.equal(system.match(/无档案｜girl/g).length, 3);
    assert.doesNotMatch(system, /<profile>|<visible>|visible=/);
    assert.match(system, /纯旁观.*pov, 2girls/);
});

test('two adjacent examples reuse the complete English scene and end each frame at its image', () => {
    for (const povEnabled of [true, false]) {
        const settings = { ...initSettings({}), povEnabled, povName: '旅人', povType: 'boy',
            profiles: [{ name: '站长', keywords: ['站长'], dna: 'girl' }, { name: '旅客', keywords: ['旅客'], dna: 'girl' }] };
        const system = compilePrompt(settings, { lines: [{ text: '站长与旅客' }] }).messages[0].content;
        const xml = system.match(/<images>\s*<shot_plan>[\s\S]*?<\/shot_plan>\s*<image_think>[\s\S]*?<\/images>/)[0];
        const sequence = xml.match(/<\/?(?:image_think|image|images)>/g);
        const frame = ['<image_think>', '</image_think>', '<image>', '</image>'];
        assert.deepEqual(sequence, ['<images>', ...frame, ...frame, '</images>']);
        const sheets = [...xml.matchAll(/<image_think>([\s\S]*?)<\/image_think>/g)].map(m => m[1]);
        const images = [...planXml(xml).matchAll(/<image>([\s\S]*?)<\/image>/g)].map(m => m[1]);
        for (const [i, sheet] of sheets.entries()) {
            const description = sheet.match(/整体画面：(.+)/)[1];
            assert.ok(images[i].includes('<scene>' + description + '</scene>'));
            for (const row of sheet.match(/^\d+｜.+$/gm)) {
                const parts = row.split('｜');
                assert.equal(parts.length, 5);
                assert.ok(description.toLowerCase().includes(parts[3]));
            }
        }
        assert.doesNotMatch(sheets[1], /衣着：|表情视线：|外貌：|<person_2>/);
        assert.match(sheets[1], /visible=none｜girl｜the right hand｜只见右手/);
        assert.doesNotMatch(images[1], /<viewer>|<character_2>/);
        assert.match(images[1], /<visible>none<\/visible>/);
    }
});

test('the viewer crop is decided before grouping and group annotations stay in the example sheets', () => {
    const settings = { ...initSettings({}), povEnabled: true, povName: '旅人', povType: 'boy',
        profiles: [{ name: '站长', keywords: ['站长'], dna: { identity: 'woman, early 40s' } }] };
    const plan = () => compilePrompt(settings, story).messages.map(m => m.content).join('\n');
    const prompt = plan();
    assert.match(prompt, /woman、female 与 girl 归到同一组/);
    const xml = prompt.match(/<images>\s*<shot_plan>[\s\S]*?<\/shot_plan>\s*<image_think>[\s\S]*?<\/images>/)[0];
    const sheets = [...xml.matchAll(/<image_think>([\s\S]*?)<\/image_think>/g)].map(m => m[1]);
    assert.match(sheets[0], /自身入画：接信的手[\s\S]*2｜我 viewer｜boy[\s\S]*girl\[1,3\] boy\[2\] → 2girls, 1boy/);
    assert.match(sheets[1], /自身入画：无[\s\S]*girl\[1\] → 1girl/);
    assert.match(sheets[0], /<viewer_frame>[^<]+人物层 2\n<\/viewer_frame>/);
    assert.doesNotMatch(sheets[1], /人物层 \d|我 viewer/);
    assert.doesNotMatch(planXml(xml), /自身入画|girl\[|boy\[|→|shot_design|viewer_frame|person_\d|shot_summary/);
    settings.povEnabled = false;
    assert.doesNotMatch(plan(), /自身入画/);
    settings.povEnabled = true;
    settings.presets[0].fixed.shotSheet = false;
    assert.doesNotMatch(plan(), /自身入画|girl\[|箭头右侧/);
});

test('person cards carry over only visible details and share their formal scene and layer numbers', () => {
    for (const profiles of [[], [{name: '站长', keywords: ['站长'], dna: 'girl'}]]) {
        const settings = { ...initSettings({}), povEnabled: true, povName: '小林', profiles };
        const system = compilePrompt(settings, story).messages[0].content;
        const pairs = [...system.matchAll(/<image_think>([\s\S]*?)<\/image_think>\s*<image>([\s\S]*?)<\/image>/g)];
        assert.equal(pairs.length, 2);
        for (const [, sheet, shot] of pairs) {
            for (const [field, tag] of [['场地物件', 'environment'], ['光影范围', 'lighting']]) {
                const value = sheet.split(field + '：')[1].split('\n')[0];
                if (tag === 'environment' && !shot.includes('<environment>')) {
                    assert.match(shot, /<scene>.*metal panel/);
                    continue;
                }
                assert.ok(shot.includes('<' + tag + '>' + value + '</' + tag + '>'));
            }
            const summary = sheet.split('<shot_summary>')[1];
            assert.doesNotMatch(summary, /动作归属：|空间排布：/);
            const extras = summary.match(/补充信息：(.+)/)[1].split('｜');
            for (const item of extras) {
                const [tag, value] = item.split('=');
                assert.ok(shot.includes('<' + tag + '>' + value + '</' + tag + '>'));
            }
            const cast = summary.split('画面称呼：')[1].split('\n')[0];
            const cards = [...sheet.matchAll(/<person_(\d+)>([\s\S]*?)<\/person_\1>/g)];
            assert.equal(cards.length, shot.match(/<character_\d+>/g).length);
            for (const [, n, card] of cards) {
                const actor = shot.split('<character_' + n + '>')[1].split('</character_' + n + '>')[0];
                assert.ok(card.trim().startsWith(n + '｜'));
                const label = card.trim().split('｜')[3];
                const outline = card.split('画内轮廓：')[1].split('\n')[0];
                assert.ok(cast.includes(n + ' ' + label));
                assert.ok(actor.includes(', ' + outline + ', '));
                assert.doesNotMatch(actor, /medium shot|close-up|wide shot/);
                assert.equal(card.includes('外貌：'), actor.includes('<appearance>'));
                assert.equal(card.includes('衣着：'), actor.includes('<outfit>'));
                assert.match(card, /手部：|姿态：/);
            }
        }
    }
});

test('an empty scene may omit all person cards and the design never enters the formal XML', () => {
    const shot = '<image><prompts><scene_composition><camera>wide shot</camera></scene_composition></prompts></image>';
    const sheet = '<image_think><shot_design>空站台</shot_design><shot_summary>人数标签：无</shot_summary></image_think>';
    assert.equal(planXml('<images>' + sheet + shot + '</images>'), '<images>' + shot + '</images>');
});

test('drawing references distinguish the observer, visible cast and original anchor with or without a sheet', () => {
    const settings = { ...initSettings({}), povEnabled: true, povName: '齐云' };
    for (const enabled of [true, false]) {
        settings.presets[0].fixed.shotSheet = enabled;
        const { messages } = compilePrompt(settings, {lines:[{text:'齐云俯身望向三位旅客。'}]});
        const system = messages[0].content;
        const end = messages.at(-1).content;
        assert.match(end, /齐云 对应 the viewer.+looking at the viewer/);
        assert.match(end, /原创人名和拼音.+regex 仍摘原文.+同人主标签/);
        assert.match(end, /景别只写在 camera.+共用同一画框/);
        assert.match(system, /a woman reclines along the couch.+torso unobstructed/);
        assert.match(system, /纯视角以画内人物为动作主语/);
        assert.match(system, /我看见旅客扶起站长.+The traveler supports the stationmaster/);
        assert.match(end, /我身后的人留在画外/);
        assert.ok(end.includes('[P1] 齐云俯身望向三位旅客。'));
        assert.equal(system.includes('画内轮廓：'), enabled);
        assert.equal(system.includes('整体画面：'), enabled);
        if (enabled) {
            const example = system.match(/<images>\s*<shot_plan>[\s\S]*?<\/shot_plan>\s*<image_think>[\s\S]*?<\/images>/)[0];
            assert.match(example, /定格瞬间：P2｜站长把信递到小周面前｜/);
            assert.match(system, /标牌等物件只进入场景/);
            assert.match(example, /画面称呼：1 the stationmaster｜2 the viewer｜3 the traveler in navy/);
            assert.match(example, /画面称呼：1 the right hand｜视角 the viewer/);
            assert.doesNotMatch(planXml(example), /画面称呼|画内轮廓|整体画面/);
        }
    }
});
