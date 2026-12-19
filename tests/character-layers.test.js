import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPerson } from '../src/character-xml.js';
import { bindLayers } from '../src/profiles.js';
import { layeredCaption } from '../src/captions.js';
import { initSettings } from '../src/settings.js';
import { novelRequest } from '../src/providers.js';
import { marker, readShots } from '../src/story.js';
import { formatShotLog } from '../src/log-ui.js';

const actor = { ref: 'C1', dna: { identity: 'girl, fair skin', hair: 'auburn hair', eyes: 'green eyes' } };
const span = (tagName, textContent) => ({ nodeType: 1, tagName, textContent, children: [] });
const text = textContent => ({ nodeType: 3, textContent });
function prompt(...childNodes) {
    return { childNodes, children: childNodes.filter(n => n.nodeType === 1), textContent: childNodes.map(n => n.textContent).join('') };
}

test('mixed XML keeps the character prefix separate from clothing, action and visible DNA', () => {
    const { base, fields } = readPerson(prompt(text(' girl, back to viewer, '), span('outfit', 'navy coat'),
        text(', '), span('action', 'holding a ticket, turning away')), '角色 1');
    const bound = bindLayers([actor], 'C1', base, 'identity,hair', fields.appearance);
    assert.equal(layeredCaption(bound.base, { ...fields, appearance: bound.appearance }),
        'girl, back to viewer, <appearance>fair skin, auburn hair</appearance>, <outfit>navy coat</outfit>, <action>holding a ticket, turning away</action>');
    assert.deepEqual(bindLayers([actor], 'C1', 'girl, hand only', 'none'), { base: 'girl, hand only', appearance: '' });
    assert.equal(bindLayers([actor], 'C1', 'girl', 'all', 'auburn hair').appearance, 'fair skin, green eyes, auburn hair');
    assert.deepEqual(bindLayers([], '', 'boy, facing viewer', '', 'short hair'), { base: 'boy, facing viewer', appearance: 'short hair' });
});

test('plain captions remain plain and misplaced or duplicate sections are rejected', () => {
    assert.deepEqual(readPerson(prompt(text('girl, coat, running'))), { base: 'girl, coat, running' });
    const first = span('action', 'running');
    assert.throws(() => readPerson(prompt(first, first), '角色 2'), /角色 2/);
    assert.throws(() => readPerson(prompt({ ...first, children: [span('outfit', 'coat')] }), '角色 3'), /角色 3/);
    assert.throws(() => readPerson(prompt(span('profile', 'C1')), '角色 4'), /角色 4/);
});

test('literal layer text round trips through chat and both NovelAI strings without changing the JSON shape', () => {
    const config = { ...initSettings({}), seed: 42 };
    const content = 'girl, <appearance>green eyes</appearance>, <outfit>navy coat</outfit>, <action>pointing, looking up</action>';
    const plain = 'girl, green eyes, navy coat, pointing, looking up';
    const shot = { id: crypto.randomUUID(), scene: '1girl, platform', characters: [{prompt: content, uc: 'hat'}] };
    const saved = marker(shot);
    assert.doesNotMatch(saved, /<action>|<appearance>|<outfit>/);
    const [restored] = readShots(saved);
    const tagged = novelRequest(config, restored);
    assert.equal(tagged.parameters.characterPrompts[0].prompt, content);
    assert.equal(tagged.parameters.v4_prompt.caption.char_captions[0].char_caption, content);
    assert.ok(formatShotLog(config, [restored]).includes(content));
    const fallback = novelRequest({ ...config, characterXml: false }, restored);
    const old = novelRequest(config, { ...shot, characters: [{ prompt: plain, uc: 'hat' }] });
    assert.deepEqual(fallback, old);
    assert.deepEqual(JSON.parse(JSON.stringify(tagged).replaceAll(content, plain)), old);
    assert.equal(restored.characters[0].prompt, content);
});

test('older settings default to literal tags and respect the NovelAI switch on reload', () => {
    const store = {};
    const settings = initSettings(store);
    delete settings.characterXml;
    assert.equal(initSettings(store).characterXml, true);
    settings.characterXml = false;
    assert.equal(initSettings(store).characterXml, false);
});
