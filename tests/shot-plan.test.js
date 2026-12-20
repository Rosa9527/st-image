import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initSettings } from '../src/settings.js';
import { compilePrompt, parsePlan, planXml } from '../src/prompt.js';
import { exportPreset, importPresets } from '../src/presets.js';

const story = {lines: [{text:'她把信递给了站长。'}, {text:'站长的右手压下红色扳柄。'}]};
const request = cfg => compilePrompt(cfg, story).messages;
const example = cfg => request(cfg)[0].content.match(/<images>\s*<(?:shot_plan|image_think|image)>[\s\S]*?<\/images>/)[0];

test('one plan precedes the shots, with matching principal shot, anchors and count in both views', () => {
    for (const povEnabled of [true, false]) for (const count of [1, 2, 5]) {
        const cfg = {...initSettings({}), povEnabled, povName:'林雾', count, notes:'优先信件交接', thinking:'disabled'};
        const xml = example(cfg);
        const plan = xml.match(/^<images>\s*<shot_plan>([\s\S]*?)<\/shot_plan>\s*<image_think>/)[1];
        assert.equal(xml.match(/<shot_plan>/g).length, 1);
        const rows = [...plan.matchAll(/^(\d+)｜P(\d+)｜([^｜]+)｜([^｜]+)｜(.+)$/gm)];
        const shots = [...planXml(xml).matchAll(/<image>([\s\S]*?)<\/image>/g)];
        assert.equal(rows.length, Math.min(count, 2));
        assert.equal(shots.length, rows.length);
        assert.ok(plan.includes('入选：' + rows.length));
        assert.ok(plan.includes('主画面：P' + rows[0][2] + '｜' + rows[0][4]));
        assert.equal(plan.includes('连续性：'), count > 1);
        if (povEnabled) {
            assert.match(plan, /^\s*视野：小周｜P2 双眼平视前方递来的信/);
            assert.equal(plan.includes('｜P3 低头俯看红色扳柄'), count > 1);
            assert.doesNotMatch(xml, /密令|值班室|P1｜|<paragraph>1<\/paragraph>/);
            assert.doesNotMatch(planXml(xml), /视野：/);
        } else assert.doesNotMatch(plan, /视野：/);
        for (const [i, [, number, paragraph, quote, , size]] of rows.entries()) {
            assert.equal(Number(number), i + 1);
            assert.ok(shots[i][1].includes('<paragraph>' + paragraph + '</paragraph><regex>' + quote + '</regex>'));
            assert.ok(shots[i][1].includes('<camera>' + size));
        }
        const last = request(cfg).at(-1).content;
        assert.ok(last.includes('优先信件交接'));
        assert.ok(last.includes('本轮上限 ' + count + ' 张'));
        assert.equal(request(cfg)[0].content.includes('随移动和转身更新视野'), povEnabled);
    }
});

test('planner defaults on for older presets, and both switches round-trip independently', () => {
    const cfg = initSettings({});
    delete cfg.presets[0].fixed.shotPlan;
    assert.match(example(cfg), /<shot_plan>/);
    for (const shotSheet of [true, false]) for (const shotPlan of [true, false]) {
        Object.assign(cfg.presets[0].fixed, {shotPlan, shotSheet});
        cfg.presets = importPresets(exportPreset(cfg.presets[0]));
        const prompt = request(cfg).map(m=>m.content).join('\n');
        assert.equal(prompt.includes('shot_plan'), shotPlan);
        assert.equal(prompt.includes('image_think'), shotSheet);
        assert.equal(example(cfg).match(/<image>/g).length, shotPlan || shotSheet ? 2 : 1);
        assert.doesNotMatch(planXml(example(cfg)), /shot_plan|image_think|入选：|定格瞬间/);
    }
});

test('an observer with closed eyes can return a zero-shot list without creating an image', () => {
    const raw = `<images>
<shot_plan>
视野：林雾｜P1 始终闭着双眼，眼前只有黑暗，无可见画面
主画面：无
入选：0
</shot_plan>
</images>`;
    const lines = [{text:'林雾始终闭着双眼，只听到隔壁纸张的摩擦声。'}];
    assert.deepEqual(parsePlan(raw, lines, 2, [], {name:'林雾'}), []);
    assert.deepEqual(parsePlan('<images></images>', lines, 2, [], {name:'林雾'}), []);
    assert.throws(() => parsePlan('<images><shot_plan>未闭合</images>', lines, 2, [], {name:'林雾'}), /未闭合/);
});

test('the plan is log-only even with markup, repeated tags or no sheets', () => {
    const image = '<image><paragraph>3</paragraph></image>';
    const plan = '<shot_plan>雨 & 风 < 3 <image><paragraph>1</paragraph></image></shot_plan>';
    const before = '<images>' + image + '</images>';
    assert.equal(planXml('<images>' + plan + '<image_think>镜头</image_think>' + image + '</images>'), before);
    assert.equal(planXml('<images>' + plan + plan + image + '</images>'), before);
    assert.equal(planXml('<images><shot_plan/>' + image + '</images>'), before);
    assert.equal(planXml('<images/>'), '<images/>');
    assert.equal(planXml(before), before);
    assert.throws(() => planXml('<images><shot_plan>漏闭合' + image + '</images>'), /整轮选镜表标签未闭合/);
    assert.throws(() => planXml('<images><shot_plan></image_think></images>'), /整轮选镜表标签不匹配/);
});
