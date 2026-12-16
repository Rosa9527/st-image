import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionTags, sceneCaption } from '../src/captions.js';
import { bindDNA, exampleDNA } from '../src/profiles.js';
import { initSettings } from '../src/settings.js';
import { compilePrompt } from '../src/prompt.js';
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
    assert.match(upgraded.presets[1].name, /2\.0/);
    assert.equal(initSettings(store).presets.length, 2);
});
