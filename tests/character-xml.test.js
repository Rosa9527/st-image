import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCharacters } from '../src/character-xml.js';
import { planXml } from '../src/prompt.js';

const layer = (n, body, end = n) => `<character_${n}>${body}</character_${end}>`;
const person = ref => `<profile>C${ref}</profile><visible>all</visible><prompt>girl, traveler ${ref}</prompt>`;
const viewer = '<viewer>true</viewer><prompt>boy, pov, hands only</prompt>';
const shot = (n, body) => `<image><paragraph>${n}</paragraph><prompts><scene_composition>pov, station</scene_composition>${body}</prompts></image>`;
const follow = n => shot(n, layer(1, person(1), 2) + viewer + '</character_2>');
const pair = n => shot(n, layer(1, person(1)) + layer(2, viewer));

test('six images: repair repeated numbers, wrong closing indices and missing viewer openers per shot', () => {
    const raw = [
        shot(2, layer(1, viewer) + layer(1, person(1)) + layer(2, person(3)) + layer(3, person(2))),
        shot(6, layer(1, person(3), 2)),
        pair(8), follow(11), follow(15),
        shot(26, layer(1, person(1)) + layer(2, person(2))),
    ];
    const expected = [
        shot(2, layer(1, viewer) + layer(2, person(1)) + layer(3, person(3)) + layer(4, person(2))),
        shot(6, layer(1, person(3))),
        pair(8), pair(11), pair(15), raw[5],
    ];
    const text = '<images>' + raw.map(item => '<image_think>画面资料</image_think>' + item).join('') + '</images>';
    const result = normalizeCharacters(planXml(text));
    assert.deepEqual(result.repaired, [1, 2, 4, 5]);
    assert.equal(result.xml, '<images>' + expected.join('') + '</images>');
    assert.deepEqual(normalizeCharacters(result.xml), { xml: result.xml, repaired: [] });
});

test('ignore quoted markup, comments and text outside the prompts block', () => {
    const body = '<!--<character_3>--><prompt><![CDATA[<viewer>true</viewer>]]> &lt;character_8&gt;</prompt>';
    const xml = '<images>' + shot(1, layer(1, body))
        .replace('<paragraph>', '<title_styled>chapter 3</title_styled><paragraph>')
        .replace('<character_1>', '<character_1 id="C3">') + '</images>';
    assert.deepEqual(normalizeCharacters(xml), { xml, repaired: [] });
});

test('reject ambiguous character boundaries without moving fields to another actor', () => {
    assert.throws(() => normalizeCharacters(shot(1, layer(1, layer(2, viewer)))), /第 1 镜角色标签未配对/);
    assert.throws(() => normalizeCharacters(shot(1, layer(1, viewer) + '<prompt>unknown</prompt>')), /缺少所属角色/);
    assert.throws(() => normalizeCharacters(shot(1, '<character_1>' + person(3))), /缺少结束标签/);
    assert.throws(() => normalizeCharacters(shot(1, '</character_2>')), /未配对/);
});
