import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { bindDNA } from '../src/profiles.js';
import { compilePrompt } from '../src/prompt.js';
import { povComposition, viewerCaption } from '../src/pov.js';
import { formatShotLog } from '../src/log-ui.js';
import { novelRequest } from '../src/providers.js';
import { sceneCaption } from '../src/captions.js';

test('a full sentence joins tags cleanly without changing literal lettering', () => {
    assert.equal(sceneCaption('1girl, station, Text: Stop.', 'A woman waves.'), '1girl, A woman waves, station, Text: Stop.');
    assert.equal(sceneCaption('1girl', 'A woman waves.'), '1girl, A woman waves.');
});

const story = { lines: [{ text: '林雾和两位旅客在站台交换车票。' }] };
const profiles = [{ name: '林雾', keywords: ['林雾'], ref: 'C1', dna: {
    identity: 'girl, fair skin', eyes: 'grey eyes', face: 'freckles', hair: 'short hair',
} }];

test('POV type override controls the prompt, partial viewer and total without adding an actor', () => {
    const cfg = { ...initSettings({}), povEnabled: true, povName: '林雾', profiles };
    assert.equal(compilePrompt(cfg, story).viewpoint.type, 'girl');
    cfg.povType = 'boy';
    const { messages, viewpoint } = compilePrompt(cfg, story);
    assert.equal(viewpoint.type, 'boy');
    assert.match(messages.at(-1).content, /该层类型为 boy/);
    assert.doesNotMatch(messages.at(-1).content, /freckles/);
    const partial = viewerCaption('other, pov, hands only, catching a ticket', viewpoint);
    assert.equal(partial, 'boy, pov, out of frame, hands only, catching a ticket');
    const cast = [{ prompt: 'girl, seated' }, { prompt: 'girl, standing' }];
    assert.equal(povComposition('1girl, 1girl, 1other, platform', cast), 'pov, 2girls, platform');
    assert.equal(povComposition('1girl, 1girl, 1other, platform', [...cast, { prompt: partial }]), 'pov, 2girls, 1boy, platform');
    cfg.povType = 'auto';
    cfg.povName = '旅客';
    assert.equal(compilePrompt(cfg, story).viewpoint.type, undefined);
    cfg.povEnabled = false;
    assert.equal(compilePrompt(cfg, story).viewpoint, null);
});

test('explicit individual crop wins over all without affecting another face', () => {
    const bind = (p, visible = 'all') => bindDNA(profiles, 'C1', p, visible);
    assert.equal(bind('girl, hands only, holding a key'), 'girl, hands only, holding a key');
    assert.equal(bind('girl, head out of frame, reaching'), 'girl, fair skin, head out of frame, reaching');
    assert.equal(bind('girl, lower body only'), 'girl, fair skin, lower body only');
    assert.equal(bind('girl, back to viewer'), 'girl, fair skin, short hair, back to viewer');
    assert.equal(bind('girl, torso only', 'none'), 'girl, torso only');
    assert.match(bind('girl, close-up, looking up'), /freckles, grey eyes, short hair/);
    assert.match(bind('girl, embracing from behind, smiling'), /freckles, grey eyes/);
});

test('the camera and timing guidance is delivered with and without the optional sheet', () => {
    const config = initSettings({});
    for (const enabled of [true, false]) {
        config.presets[0].fixed.shotSheet = enabled;
        const system = compilePrompt(config, story).messages[0].content;
        assert.match(system, /一镜一瞬间/);
        assert.match(system, /不使用原创角色姓名/);
        assert.match(system, /一个景别和一个主要焦点/);
        assert.equal(system.includes('对应 visible 取值'), enabled);
    }
});

test('the copyable shot log matches the generation captions and excludes unrelated settings', () => {
    const config = { ...initSettings({}), llmKey: 'private1', naiKey: 'private2', style: 'watercolor', negative: 'blur' };
    const shot = { title: '交接', index: 7, scene: 'pov, 1girl, 1boy, platform', characters: [
        { prompt: 'girl, station uniform', uc: 'holding a ticket' }, { prompt: 'boy, pov, hands only' },
    ] };
    const result = formatShotLog(config, [shot]);
    const req = novelRequest(config, shot);
    assert.match(result, /第 1 镜 · P8 · 交接/);
    assert(result.includes(req.input));
    assert(result.includes(req.parameters.negative_prompt));
    for (const c of req.parameters.characterPrompts) {
        assert(result.includes(c.prompt));
        if (c.uc) assert(result.includes(c.uc));
    }
    assert.doesNotMatch(result, /private1|private2|undefined|image_think/);
});
