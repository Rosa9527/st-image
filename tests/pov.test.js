import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { compilePrompt } from '../src/prompt.js';
import { povComposition, povPerson, resolveViewpoint, viewerCaption } from '../src/pov.js';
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

test('the viewer portrait stays out of matched profiles while the other actor keeps the correct profile number', () => {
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

test('the observer keeps unique names for selecting scenes without bringing in portrait DNA', () => {
    const config = settings();
    for (const p of config.profiles) p.keywords.push('队长');
    const user = () => compilePrompt(config, story).messages.at(-1).content;
    assert.match(user(), /视角人物林雾的其他称呼：阿雾。/);
    config.povName = '阿雾';
    assert.match(user(), /视角人物阿雾的其他称呼：林雾。/);
    assert.doesNotMatch(user(), /silver hair/);
    config.presets[0].fixed.cast = false;
    assert.doesNotMatch(user(), /其他称呼/);
});

test('POV limits selection before ranking even with planning disabled or a different narrator', () => {
    const config = settings();
    config.notes = '优先画撕信';
    const sample = {lines: [
        {text:'我是齐云，我在关着门的室内撕碎了信。'},
        {text:'林雾在门外，只听见撕纸的声音。'},
        {text:'门打开后，林雾才看见一地碎纸。'},
    ]};
    for (const shotPlan of [false, true]) for (const shotSheet of [false, true]) {
        Object.assign(config.presets[0].fixed, {shotPlan, shotSheet});
        const [system, user] = compilePrompt(config, sample).messages.map(m => m.content);
        assert.doesNotMatch(system, /只有一张时直接画这个事件|不得用一件道具/);
        assert.match(system, /只听见.*被挡住.*转身后才看见结果.*行号与短摘取自该处/);
        assert.match(user, /优先画撕信[\s\S]*只选林雾当时亲眼看到的画面.*全轮无可见画面时只返回 <images><\/images>/);
        assert.equal(user.includes('视野：林雾'), shotPlan);
        assert.equal(system.includes('视野：小周'), shotPlan);
        assert.equal(system.includes('viewer_frame'), shotSheet);
    }
    const core = config.presets[0].entries.find(e => e.name === '核心事件与主镜头');
    core.content = '优先画看见碎纸的瞬间';
    assert.match(compilePrompt(config, sample).messages[0].content, /优先画看见碎纸的瞬间/);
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
    assert.match(system, /<scene_composition>pov,.*<scene>The stationmaster.*fingertips in the foreground.*right edge/);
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

test('a participating viewer has a partial layer, not a portrait or a forced male identity', () => {
    const config = settings();
    config.profiles[0].dna = { identity: 'woman, late 20s', hair: 'silver hair' };
    const { messages, viewpoint } = compilePrompt(config, story);
    assert.equal(viewpoint.type, 'girl');
    assert.match(messages[0].content, /<character_2><viewer>true<\/viewer>/);
    assert.match(messages[0].content, /target#foot massage/);
    assert.match(messages[0].content, /source#foot massage/);
    assert.match(messages.at(-1).content, /该层类型为 girl.*纯旁观时省略/);
    assert.doesNotMatch(JSON.stringify(messages), /观察者永远不建|silver hair/);
    assert.equal(viewerCaption('boy, pov, hands only, out of frame, portrait, full body, solo, holding a ticket', viewpoint),
        'girl, pov, out of frame, hands only, holding a ticket');
    assert.equal(viewerCaption('hands only', {}), 'other, pov, out of frame, hands only');
    assert.equal(viewerCaption('man, hands only', {}), 'boy, pov, out of frame, hands only');
});

test('recount a POV interaction and retain independent roles and local negatives after saving and resuming', () => {
    const characters = [
        { prompt: povPerson("woman, late 20s, target#foot massage, her right leg extended toward the viewer, applying eyeliner"), uc: "massaging another person's foot" },
        { prompt: viewerCaption("man, hands only, source#foot massage, holding the woman's right foot", {}), uc: 'full body' },
    ];
    const composition = povComposition('1woman, solo, pov, pov hands, 2people, seated woman, mirror', characters, false);
    const scene = sceneCaption(composition, "The viewer massages the woman's right foot.");
    const [shot] = readShots(marker({ id: crypto.randomUUID(), title: '描妆', scene, characters }));
    const { input, parameters } = novelRequest(initSettings({}), shot);
    assert.match(input, /1girl, 1boy/);
    assert.doesNotMatch(input, /1woman|solo|2people|source#|target#/);
    assert.match(input, /pov hands/);
    const positive = parameters.v4_prompt.caption.char_captions.map(c => c.char_caption);
    const negative = parameters.v4_negative_prompt.caption.char_captions.map(c => c.char_caption);
    assert.match(positive[0], /^girl, late 20s, target#.*her right leg.*applying eyeliner/);
    assert.match(positive[1], /^boy, pov, out of frame, hands only, source#/);
    assert.deepEqual(positive, parameters.characterPrompts.map(c => c.prompt));
    assert.deepEqual(negative, characters.map(c => c.uc));
    assert.doesNotMatch(parameters.negative_prompt, /massaging/);
});

test('spectating does not add an actor and two same-type participants share one count', () => {
    assert.equal(povPerson('girl, woman, late 20s, reading'), 'girl, late 20s, reading');
    assert.equal(povPerson('black hair, man, waving'), 'boy, black hair, waving');
    const subject = { prompt: 'girl, holding a mirror' };
    assert.equal(povComposition('1woman, solo, parlor', [subject]), 'pov, 1girl, parlor');
    assert.equal(povComposition('1woman, 1man, parlor', [subject, { prompt: 'girl, pov, hands only' }]), 'pov, 2girls, parlor');
    const ordinary = compilePrompt({ ...settings(), povEnabled: false }, story);
    assert.doesNotMatch(JSON.stringify(ordinary.messages), /<viewer>|source#foot massage|target#foot massage/);
});
