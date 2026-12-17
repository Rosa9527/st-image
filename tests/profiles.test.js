import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindDNA, dnaTags, exampleDNA, originalFields, profileFields, extractionMessages, matchProfiles, parseDraft, profileData } from '../src/profiles.js';
import { entry } from '../src/presets.js';
import { compilePrompt } from '../src/prompt.js';
import { initSettings } from '../src/settings.js';
import { storyContext } from '../src/story.js';
import { queryQuota } from '../src/providers.js';
import { refillText } from '../src/quota.js';

const mist = profileData('林雾', '林雾、阿雾, Lin，lin', 'silver hair, green eyes, green eyes');
const sky = profileData('齐云', '', 'black hair, blue eyes');
const profiles = [mist, sky];

test('normalize tags, deduplicate aliases, use the name when no keyword is supplied', () => {
    assert.deepEqual(mist.keywords, ['林雾', '阿雾', 'Lin']);
    assert.equal(mist.dna, 'silver hair, green eyes');
    assert.deepEqual(sky.keywords, ['齐云']);
    assert.throws(() => profileData('', 'abc', 'eyes'));
    assert.throws(() => profileData('X', 'abc', '，'));
});

test('only current visible plot matches profiles, never history, player text, hidden text or world info', () => {
    const story = storyContext([
        { name: 'A', mes: '齐云在港口' }, { is_user: true, mes: '寻找齐云' },
        { mes: '<think>齐云</think>ＬＩＮ下船了。' },
    ], 2, 2);
    const config = { ...initSettings({}), profiles };
    const selected = matchProfiles(profiles, story.lines);
    assert.deepEqual(selected.map(p => p.name), ['林雾']);
    const { messages } = compilePrompt(config, story);
    assert(messages[0].content.includes('你负责把本轮叙事'));
    assert.match(messages[1].content, /silver hair/);
    assert(!JSON.stringify(messages).includes('blue eyes'));
    config.presets[0].entries = [entry({ content: '人物 {{角色启用列表}}\\n{{世界书触发}} {{正文}}' })];
    const content = compilePrompt(config, story).messages[1].content;
    assert.equal(content.match(/silver hair/g).length, 1);
    assert(!content.includes('{{'));
});

test('apply DNA by reference, keep dynamic state and never assume order or presence', () => {
    const selected = matchProfiles(profiles, [{ text: '齐云走向阿雾。' }]);
    assert.equal(bindDNA(selected, 'C2', 'boy, boots'), 'boy, black hair, blue eyes, boots');
    assert.equal(bindDNA(selected, 'C1', 'girl, silver hair, scarf'), 'girl, silver hair, green eyes, scarf');
    assert.equal(bindDNA(selected, '', 'girl, scarf'), 'girl, scarf');
    assert.throws(() => bindDNA(selected, 'C3', 'girl'));
    assert(!mist.dna.includes('scarf'));
});

test('AI draft uses only selected sources, keeps the requested name and requires evidence', () => {
    const entries = [{ title: '相片', content: '林雾，有绿眼睛。' }];
    const messages = extractionMessages('林雾', entries);
    assert.deepEqual(JSON.parse(messages[1].content), { name: '林雾', entries });
    const draft = parseDraft('林雾', '```json\n{"name":"other","keywords":["阿雾"],"dna":{"eyes":["green eyes","blue_coat","smiling"]}}\n```');
    assert.deepEqual(draft, { name: '林雾', keywords: ['林雾', '阿雾'], kind: 'original', dna: { identity: '', face: '', eyes: 'green eyes', nose: '', hair: '' } });
    assert.throws(() => parseDraft('林雾', '{"dna":[]}'));
    assert.throws(() => parseDraft('林雾', 'no data'));
    assert.throws(() => extractionMessages('林雾', []));
});

test('v0.2 customizations survive migration exactly once', () => {
    const store = { stImage: { version: 2, preset: '我的专属预设', model: 'chosen', enabled: true } };
    const next = initSettings(store);
    assert.equal(next.version, 10);
    assert.equal(next.tokens, 20000);
    assert.equal(next.presets[next.presetIndex].entries[0].content, '我的专属预设');
    assert.equal(next.model, 'chosen');
    assert.equal(next.enabled, true);
    next.profiles.push(mist);
    assert.deepEqual(initSettings(store).profiles, [mist]);
});

test('subscription uses the NovelAI token and preserves a relay prefix', async t => {
    const config = { naiKey: 'Bearer token', naiUrl: 'https://example.org/nai/ai/generate-image/', llmKey: 'different' };
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(url.href, 'https://example.org/nai/user/subscription');
        assert.equal(options.headers.Authorization, 'Bearer token');
        return Response.json({
            tier: 3, active: true, usage: { percent: 72, timeUntilNextPercent: 301 },
            trainingStepsLeft: { fixedTrainingStepsLeft: 240, purchasedTrainingSteps: 15 },
        });
    });
    const quota = await queryQuota(config);
    assert.equal(quota.tier, 'Opus');
    assert.equal(quota.anlas, 255);
    assert.equal(quota.percent, 72);
    assert.equal(refillText(quota), '约 6 分钟后恢复 1%');
    assert.equal(refillText({ ...quota, negative: true }), '额度透支');
});

test('missing quota is not invented and failed requests do not return fake balances', async t => {
    const config = { naiKey: 'token', naiUrl: 'https://image.novelai.net' };
    const responses = [Response.json({ tier: 3 }), Response.json({}, { status: 401 })];
    t.mock.method(globalThis, 'fetch', async () => responses.shift());
    const quota = await queryQuota(config);
    assert.equal(quota.anlas, null);
    assert.equal(quota.percent, null);
    await assert.rejects(queryQuota(config), /未授权/);
});

test('original DNA has five fields, caps each AI category at five and excludes transient tags', () => {
    const message = extractionMessages('林雾', [{ title: '人物', content: '林雾' }])[0].content;
    for (const key of originalFields) assert(message.includes('"' + key + '"'));
    const draft = parseDraft('林雾', JSON.stringify({ dna: {
        ...exampleDNA, eyes: exampleDNA.eyes + ', extra eye detail', hair: ['silver hair', 'blue_coat', 'smiling'],
        traits: 'hat', tag: 'other (other)', extra: 'red hair',
    } }));
    assert.deepEqual(draft.dna, { ...exampleDNA, hair: 'silver hair' });
    assert.throws(() => parseDraft('林雾', '{"dna":{"eyes":["smiling"]}}'));
    assert.throws(() => parseDraft('林雾', '{"dna":[]}'));
    assert.throws(() => profileData('林雾', '', {}));
});

test('fan template uses one canonical tag and optional short appearance only', () => {
    const message = extractionMessages('齐云', [{ title: '人物', content: '齐云' }], 'fan')[0].content;
    assert.match(message, /作品/);
    assert(!message.includes('identity'));
    const tag = 'qi yun (sea fog)';
    const draft = parseDraft('齐云', JSON.stringify({ dna: {
        tag, traits: ['black hair', 'coat', 'blue eyes', 'short hair', 'fourth'], face: 'pointed chin',
    } }), 'fan');
    assert.deepEqual(draft.dna, { tag, traits: 'black hair, blue eyes, short hair' });
    assert.deepEqual(profileData('齐云', '', { tag }, 'fan').dna, { tag, traits: '' });
    assert.throws(() => profileData('齐云', '', { tag: 'one, two' }, 'fan'));
    assert.throws(() => parseDraft('齐云', '{"dna":{"tag":""}}', 'fan'));
});

test('mixed profiles bind to the correct character while keeping shot state separate', () => {
    const original = profileData('林雾', '阿雾', exampleDNA);
    const fan = profileData('齐云', '', { tag: 'qi yun (sea fog)', traits: 'blue eyes' }, 'fan');
    const lines = [{ text: '齐云向阿雾挥手。' }];
    const matched = matchProfiles([original, fan], lines);
    const [system, user] = compilePrompt({ ...initSettings({}), profiles: [original, fan] }, { lines }).messages;
    assert(system.content.includes('distinct double eyelids'));
    assert(system.content.includes('character name (work title)'));
    assert(user.content.includes('"kind":"fan"'));
    assert(user.content.includes('"nose":"small delicate nose, high straight nose bridge"'));
    const left = bindDNA(matched, 'C2', 'boy, qi yun (sea fog), waving');
    const right = bindDNA(matched, 'C1', 'girl, fair skin, navy coat, looking back');
    assert.equal(left, 'boy, qi yun (sea fog), blue eyes, waving');
    assert.equal(right, Object.values(exampleDNA).join(', ') + ', navy coat, looking back');
    assert.deepEqual(original.dna, exampleDNA);
});

test('v0.3 tags still apply and can be edited without losing unclassified features', () => {
    assert.deepEqual(profileFields(mist), { extra: mist.dna });
    const updated = profileData('林雾', mist.keywords, { ...profileFields(mist), eyes: 'green eyes', face: 'freckles' });
    assert.deepEqual(dnaTags(updated), ['freckles', 'green eyes', 'silver hair']);
    assert.equal(updated.dna.extra, mist.dna);
});
