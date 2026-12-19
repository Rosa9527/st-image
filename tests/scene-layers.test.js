import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { compilePrompt } from '../src/prompt.js';
import { readScene } from '../src/character-xml.js';
import { captionTags, layeredScene, sceneCaption } from '../src/captions.js';
import { povComposition } from '../src/pov.js';
import { novelRequest } from '../src/providers.js';
import { marker, readShots } from '../src/story.js';
import { formatShotLog } from '../src/log-ui.js';

const text = textContent => ({ nodeType: 3, textContent });
const child = (tagName, textContent) => ({ nodeType: 1, tagName, textContent, children: [] });
const element = (...childNodes) => ({ childNodes, children: childNodes.filter(n => n.nodeType === 1) });
const main = 'The inspector raises a lamp, lighting the sign.';
const fields = {
    camera: 'medium shot, low angle, focus on the lamp',
    layout: 'pillar on the left, lamp in front, sign behind',
    environment: 'rainy platform, low angle, blue sign',
    lighting: 'light from the lamp, orange light, dim background',
};
const sections = Object.entries({ main_action: main, ...fields }).map(([k, v]) => `<${k}>${v}</${k}>`);
const caption = layeredScene('1girl, Text: STOP, WAIT', main, fields);

test('scene XML uses canonical order and passes the complete lettering through at the end', () => {
    const { base, fields: parts } = readScene(element(text('1girl, '), child('layout', fields.layout),
        text(', '), child('camera', fields.camera), child('environment', fields.environment),
        child('lighting', fields.lighting), text(', Text: STOP, WAIT')), '镜头');
    assert.deepEqual(parts, fields);
    assert.equal(layeredScene(base, main, parts), caption);
    assert.deepEqual(captionTags(caption), ['1girl', ...sections, 'Text: STOP, WAIT']);
    assert.equal(sceneCaption(caption, '', '1.2::fog, rain::, low angle'),
        ['1.2::fog, rain::', 'low angle', '1girl', ...sections, 'Text: STOP, WAIT'].join(', '));
});

test('POV recount and style ordering keep structured sections whole with no repeated actions', () => {
    const prefix = povComposition('pov, 1girl, 1woman, solo, nsfw', [{prompt:'girl'}, {prompt:'girl'}]);
    const scene = layeredScene(prefix, main, fields);
    assert.equal(sceneCaption(scene, '', 'watercolor'), ['nsfw', '2girls', 'watercolor', 'pov', ...sections].join(', '));
    assert.equal(sceneCaption(sceneCaption(scene)), scene);
    assert.equal(layeredScene('1girl, station', 'Walking.'), '1girl, Walking, station');
    assert.equal(layeredScene('', '', {camera:'wide shot', layout:undefined}), '<camera>wide shot</camera>');
});

test('after saving and resuming, independent scene and actor switches only change their own caption text', () => {
    const cfg = { ...initSettings({}), seed: 1234, style: 'film grain' };
    const character = 'girl, <action>raising a lamp</action>';
    const raw = marker({ id: crypto.randomUUID(), scene: caption, characters: [{ prompt: character, uc: 'hat' }] });
    assert.doesNotMatch(raw, /<camera>|<layout>|<main_action>/);
    const [shot] = readShots(raw);
    assert.equal(shot.scene, caption);
    const expected = novelRequest(cfg, shot);
    for (const sceneXml of [true, false]) for (const characterXml of [true, false]) {
        const config = { ...cfg, sceneXml, characterXml };
        const req = novelRequest(config, shot);
        const scene = 'film grain, ' + (sceneXml ? caption : caption.replace(/<[^>]+>/g, ''));
        const actor = characterXml ? character : 'girl, raising a lamp';
        const updated = structuredClone(expected);
        updated.input = updated.parameters.v4_prompt.caption.base_caption = scene;
        updated.parameters.characterPrompts[0].prompt = updated.parameters.v4_prompt.caption.char_captions[0].char_caption = actor;
        assert.deepEqual(req, updated);
        const log = formatShotLog(config, [{ ...shot, index: 1 }]);
        assert.ok(log.includes(scene) && log.includes(actor));
    }
});

test('all built-in examples separate framing, layout, setting and lighting, including with the sheet off', () => {
    const cfg = { ...initSettings({}), povName: '齐云' };
    for (const povEnabled of [false, true]) for (const sheet of [false, true]) {
        cfg.presets[0].fixed.shotSheet = sheet;
        const system = compilePrompt({ ...cfg, povEnabled }, { lines: [{text: '站台'}] }).messages[0].content;
        const scenes = [...system.matchAll(/<scene_composition>(.*?)<\/scene_composition>/gs)];
        assert.equal(scenes.length, sheet ? 2 : 1);
        for (const [, scene] of scenes) {
            assert.deepEqual([...scene.matchAll(/<(\w+)>/g)].map(m => m[1]), Object.keys(fields));
        }
    }
});

test('legacy scene settings opt in once and respect disabled flags; duplicate sections fail visibly', () => {
    const store = {};
    const cfg = initSettings(store);
    delete cfg.sceneXml;
    cfg.characterXml = false;
    assert.equal(initSettings(store).sceneXml, true);
    cfg.sceneXml = false;
    assert.equal(initSettings(store).sceneXml, false);
    assert.equal(cfg.characterXml, false);
    assert.throws(() => readScene(element(child('camera', 'wide'), child('camera', 'tight')), '第 1 镜场景'), /第 1 镜场景/);
});
