import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { compilePrompt } from '../src/prompt.js';
import { povComposition, resolveViewpoint } from '../src/pov.js';
import { novelRequest } from '../src/providers.js';
import { sceneCaption } from '../src/captions.js';
import { marker, readShots } from '../src/story.js';

const story = { lines: [{ text: '阿雾接过齐云递来的车票。' }] };
function settings() {
    return { ...initSettings({}), povEnabled: true, povName: '林雾', profiles: [
        { name: '林雾', keywords: ['林雾', '阿雾'], dna: 'silver hair' },
        { name: '齐云', keywords: ['齐云'], dna: 'black hair' },
    ] };
}

test('POV is opt-in and switching it off restores the exact regular prompt, even after migration', () => {
    const store = { stImage: settings() };
    delete store.stImage.povEnabled;
    delete store.stImage.povName;
    const config = initSettings(store);
    assert.equal(config.povEnabled, false);
    assert.equal(config.povName, '');
    const initial = compilePrompt(config, story);
    config.povName = '林雾';
    config.povEnabled = true;
    const saved = structuredClone(config.presets);
    const first = compilePrompt(config, story);
    assert.deepEqual(config.presets, saved);
    assert.notDeepEqual(first.messages, initial.messages);
    config.povEnabled = false;
    assert.deepEqual(compilePrompt(config, story), initial);
    assert.equal(initSettings(store).povName, '林雾');
});

test('the viewer stays out of character layers while the other actor keeps the correct profile number', () => {
    const { profiles, messages, viewpoint } = compilePrompt(settings(), story);
    assert.deepEqual(profiles.map(p => p.ref), ['C2']);
    assert.equal(viewpoint.ref, 'C1');
    const [system, user] = messages.map(m => m.content);
    assert.match(system, /第一人称分镜/);
    assert.match(system, /<scene_composition>pov,/);
    assert.match(system, /<profile>C2<\/profile>/);
    assert.doesNotMatch(system, /<profile>C1|Two porters|A traveler on the left|双方分别写|实际参与者同框/);
    assert.match(user, /所有分镜固定从林雾的双眼看出去/);
    assert.match(user, /black hair/);
    assert.doesNotMatch(user, /silver hair/);
    const reverse = compilePrompt({ ...settings(), povName: '齐云' }, story);
    assert.equal(reverse.viewpoint.ref, 'C2');
    assert.equal(reverse.profiles[0].name, '林雾');
});

test('POV supports unregistered names, unique aliases and disabled fixed entries without overwriting custom instructions', () => {
    const config = settings();
    config.povName = ' 阿雾 ';
    const alias = compilePrompt(config, story);
    assert.equal(alias.viewpoint.ref, 'C1');
    assert.match(alias.messages.at(-1).content, /固定从阿雾的双眼看出去/);
    const preset = config.presets[0];
    preset.fixed = { context: false, notes: false, cast: false };
    preset.entries.find(e => e.name === '景别与机位').content = '我的镜头设置';
    config.povName = '小舟';
    const result = compilePrompt(config, story);
    const text = result.messages.map(m => m.content).join('\n');
    assert.match(text, /我的镜头设置/);
    assert.match(text, /固定从小舟的双眼看出去/);
    assert.doesNotMatch(text, /silver hair|black hair|视角资料|<profile>C/);
    assert.equal(result.viewpoint.ref, undefined);
    config.povName = '  ';
    assert.throws(() => compilePrompt(config, story), /视角人物/);
});

test('ambiguous aliases and substrings do not silently detach another profile', () => {
    const profiles = settings().profiles.map((p, i) => ({ ...p, keywords: ['队长'], ref: 'C' + (i + 1) }));
    for (const name of ['队长', '林']) {
        assert.equal(resolveViewpoint({ povEnabled: true, povName: name }, profiles).ref, undefined);
    }
});

test('POV framing survives saving and resuming with the switch off, preserving lettering and action', () => {
    const composition = povComposition('1girl, 1boy, solo, POV, first_person_view, over-the-shoulder, third person view, pier, Text: A, B', [{ prompt: 'boy, coat' }], true);
    const scene = sceneCaption(composition, 'A man offers a ticket to the viewer.');
    const shot = { id: crypto.randomUUID(), title: '车票', scene, characters: [{ prompt: 'boy, coat' }] };
    const [restored] = readShots(marker(shot));
    const request = novelRequest(initSettings({}), restored);
    assert.equal(request.input.match(/\bpov\b/gi).length, 1);
    assert.match(request.input, /1boy.*ticket to the viewer.*pier, Text: A, B/);
    assert.doesNotMatch(request.input, /1girl|solo|shoulder|first_person|third person/);
    assert.equal(request.parameters.v4_prompt.caption.base_caption, request.input);
    assert.equal(povComposition('quiet room, moonlight', [], false), 'pov, quiet room, moonlight');
});

test('spatial guidance appears only in POV requests and reaches the final turn even with notes disabled', () => {
    const config = settings();
    config.presets[0].fixed.notes = false;
    const sample = { lines: [{ text: '林雾坐在船尾，望向船头的灯。' }] };
    const { messages } = compilePrompt(config, sample);
    const system = messages[0].content;
    assert.match(system, /区分主体朝向、动作方向与观察方向/);
    assert.match(system, /stern toward the bow.*bow toward the stern/);
    assert.match(system, /<scene_composition>pov,.*foreground.*stationmaster behind the letter/);
    assert.doesNotMatch(system, /从画面下缘进入|hand reaches up from the lower edge/);
    assert.match(messages.at(-1).content, /scene_composition.*近处.*远处/);
    config.povEnabled = false;
    const regular = compilePrompt(config, sample).messages.map(m => m.content).join('\n');
    assert.doesNotMatch(regular, /空间与透视方向|stern toward the bow|从哪端看向哪端/);
});

test('POV uses the entered name directly without a metadata block or a field glossary', () => {
    const config = { ...initSettings({}), povEnabled: true, povName: '  杨天晓  ' };
    const messages = compilePrompt(config, story).messages;
    assert.match(messages.at(-1).content, /所有分镜固定从杨天晓的双眼看出去，逐镜保留 pov/);
    assert.doesNotMatch(messages.map(m => m.content).join('\n'), /视角资料|从 name 的双眼|profileName|保留编号|"player"|"speaker"/);
    config.presets[0].entries.push({ enabled: true, role: 'user', content: '镜头归属【{{视角人物}}】' });
    assert.match(compilePrompt(config, story).messages.at(-1).content, /镜头归属【杨天晓】/);
    config.povEnabled = false;
    const normal = compilePrompt(config, story).messages.at(-1).content;
    assert.match(normal, /镜头归属【】/);
    assert.doesNotMatch(normal, /杨天晓|视角人物|所有分镜固定从/);
});
