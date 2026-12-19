import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { compilePrompt, planXml, parsePlan } from '../src/prompt.js';
import { exportPreset, importPresets } from '../src/presets.js';

const story = { lines: [{ text: '站长把信递到我面前。' }] };
const fields = ['定格瞬间', '入镜人物', '动作归属', '机位纵深', '可见状态', '环境光线'];

for (const povEnabled of [false, true]) {
    test('the six-field example precedes the matching image even with thinking off, POV=' + povEnabled, () => {
        const settings = { ...initSettings({}), thinking: 'disabled', povEnabled, povName: '小林' };
        const { messages } = compilePrompt(settings, story);
        const system = messages[0].content;
        const sheet = system.match(/<images>\s*<image_think>([\s\S]*?)<\/image_think>\s*<image>/)?.[1];
        assert.ok(sheet);
        assert.deepEqual(sheet.trim().split('\n').map(s => s.split('：')[0]), fields);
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
