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
    assert.deepEqual(parts, { scene: undefined, ...fields });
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

test('each example has one unified scene and optional modifiers, including with the sheet off', () => {
    const cfg = { ...initSettings({}), povName: '齐云' };
    for (const povEnabled of [false, true]) for (const sheet of [false, true]) {
        cfg.presets[0].fixed.shotSheet = sheet;
        const system = compilePrompt({ ...cfg, povEnabled }, { lines: [{text: '站台'}] }).messages[0].content;
        const scenes = [...system.matchAll(/<scene_composition>(.*?)<\/scene_composition>/gs)];
        assert.equal(scenes.length, sheet ? 2 : 1);
        assert.doesNotMatch(system, /main_action|\blayout\b/);
        for (const [i, [, scene]] of scenes.entries()) {
            const tags = i ? ['scene', 'camera', 'lighting'] : ['scene', 'camera', 'environment', 'lighting'];
            assert.deepEqual([...scene.matchAll(/<(\w+)>/g)].map(m => m[1]), tags);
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

test('one scene stays intact through XML, chat, style merge and both NovelAI base fields', () => {
    const paragraph = "On the left, the traveler holds the letter, one hand on each corner. The viewer's hand reaches in from below.";
    const {base, fields} = readScene(element(text('pov, 1girl, 1boy, '), child('lighting','evening, warm'),
        child('scene', paragraph), text(', Text: STOP, WAIT')), '第 1 镜');
    const scene = layeredScene(base, '', fields);
    const body = '<scene>' + paragraph + '</scene>, <lighting>evening, warm</lighting>';
    assert.equal(scene, '1girl, 1boy, pov, ' + body + ', Text: STOP, WAIT');
    assert.equal(layeredScene(base, 'obsolete action', {...fields, layout:'obsolete position'}), scene);
    const [shot] = readShots(marker({ id: crypto.randomUUID(), scene, characters: [] }));
    for (const sceneXml of [true, false]) {
        const cfg = { ...initSettings({}), style: 'watercolor', sceneXml };
        const req = novelRequest(cfg, shot);
        const expected = 'watercolor, ' + (sceneXml ? scene : scene.replace(/<[^>]+>/g, ''));
        assert.equal(req.input, expected);
        assert.equal(req.parameters.v4_prompt.caption.base_caption, expected);
        assert.ok(formatShotLog(cfg, [{ ...shot, index: 1 }]).includes(expected));
    }
});

test('a scene can stand on its own with no actors or modifiers', () => {
    const {base, fields} = readScene(element(child('scene','Rain falls over the pier.')), '空镜');
    assert.equal(layeredScene(base, '', fields), '<scene>Rain falls over the pier.</scene>');
    assert.throws(() => readScene(element(child('scene','   ')), '空镜'), /画面描述为空/);
    assert.throws(() => readScene(element(child('scene','one'),child('scene','two')), '空镜'), /重复/);
});

test('upgrading a saved default scene entry preserves the user’s switches, custom triggers and edited copies', () => {
    const store = {};
    const cfg = initSettings(store);
    const original = cfg.presets[0].entries.find(e => e.name === '场景构图与光线');
    const next = original.content;
    original.content = 'scene_composition 只写公共信息，顺序为分类、人数、景别、机位、地点、光源、关键道具。单人如 1girl, solo，多人如 1girl, 1boy，不叠加 2people。完整动作关系放 main_action，由插件并入场景。不要重复人数、地点或画质词，固定画风由插件加入。仅当原文要求画面内有文字时，末尾写 Text: 及逐字原文。';
    Object.assign(original, {enabled:false, triggerMode:'trigger', triggerWords:'站台'});
    const custom = { ...original, content: original.content + ' 自定义' };
    const before = structuredClone(custom);
    cfg.presets[0].entries.push(custom);
    initSettings(store);
    assert.equal(original.content, next);
    assert.equal(original.enabled, false);
    assert.equal(original.triggerMode, 'trigger');
    assert.equal(original.triggerWords, '站台');
    assert.deepEqual(custom, before);
});
