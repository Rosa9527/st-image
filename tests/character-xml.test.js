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

const flag = '<viewer>true</viewer>';

test('five-shot regression: ignore the stray viewer flag only before an explicit viewer layer', () => {
    const frames = [
        shot(10, layer(1, viewer) + layer(2, person(1))),
        shot(11, layer(1, viewer) + layer(2, person(1))),
        shot(21, layer(1, person(1)) + layer(2, person(3))),
        shot(26, layer(1, person(2)) + layer(2, viewer)),
        shot(31, layer(1, person(1)) + layer(2, viewer) + layer(3, person(3))),
    ];
    const expected = '<images>' + frames.join('') + '</images>';
    const raw = '<images>' + frames.map(frame => '<image_think></shot_summary>示例</shot_summary></image_think>' +
        frame.replace(/<character_\d+>(?=<viewer>)/, flag + '\n$&')).join('') + '</images>';
    const result = normalizeCharacters(planXml(raw));
    assert.deepEqual(result.repaired, [1, 2, 4, 5]);
    assert.equal(result.xml.replaceAll('\n', ''), expected);
    assert.equal(result.xml.split(flag).length - 1, 4);
    assert.deepEqual(normalizeCharacters(result.xml), {xml: result.xml, repaired: []});
});

test('drop a confirmed duplicate without consuming the next slot or changing protected text', () => {
    const quoted = '<![CDATA[' + flag + layer(2, viewer) + ']]>';
    const external = '<!--' + flag + layer(9, viewer) + '-->';
    const explicit = '<character_7>\n<viewer> 1 </viewer><prompt>boy, hand only, ' + quoted + '</prompt></character_7>';
    const clean = shot(3, external + layer(1, person(3)) + '\n' + explicit.replaceAll('_7', '_2'));
    const raw = shot(3, external + layer(1, person(3)) + '<viewer> true </viewer>\n' + explicit);
    assert.deepEqual(normalizeCharacters(raw), {xml: clean, repaired:[1]});
});

test('a stray marker cannot assign the viewer role to an unrelated or conflicting layer', () => {
    for (const next of [person(1), '<viewer>false</viewer><prompt>girl, waiting</prompt>']) {
        assert.throws(() => normalizeCharacters(shot(1, flag + layer(1, next))), /未配对/);
    }
    assert.throws(() => normalizeCharacters(shot(1, flag + '<character_1>' + viewer)), /缺少结束标签/);
});
