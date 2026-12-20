// Match the shipped text exactly. Imported custom wording, roles, switches
// and trigger rules are intentionally left alone.
import { builtinPreset, perspectiveName } from './prompt.js';

const previous = new Map([
    ['核心事件与主镜头', `先通读正文，识别此刻实际发生的事件、参与者、动作对象和结果。排除假设、回忆中提到的人物和未发生的打算。先选一幅能完整说明本轮关键事件的主镜头，给它保留配额。只有一张时直接画这个事件，除非用户明确指定其他取景。用一句英文在 main_action 写清谁在做什么、对象是谁、双方如何相对。标题概括同一事件。情绪和环境只能补充事件信息。`],
    ['场景构图与光线', `scene_composition 只写公共信息，顺序为分类、人数、景别、机位、地点、光源、关键道具。单人如 1girl, solo，多人如 1girl, 1boy，不叠加 2people。完整动作关系放 main_action，由插件并入场景。不要重复人数、地点或画质词，固定画风由插件加入。仅当原文要求画面内有文字时，末尾写 Text: 及逐字原文。`],
    ['构图与动作示例', `例如两人在码头合抬木箱，主镜头应看清两人分别托住哪一端以及木箱离地的状态。main_action 可写 Two porters facing each other lift a crate together. 左侧人物写 supporting the left end with both hands，右侧人物写 lifting the right end, knees bent。两人分处画面两边，公共构图用 full body, side view, pier, early morning light。若只画木板纹理或手指，会丢失协作关系。示例中的人物、场地和物品不得套入其他剧情。`],

]);

// Some earlier releases also prefixed this entry. Only match a complete
// historical sentence, including the old XML field name.
export function matchesPriorPerspective(content, expected) {
    return content === expected || content === expected.replace('与 scene', '与 main_action');
}

export function upgradeSceneEntries(presets) {
    const defaults = new Map(builtinPreset().entries.map(e => [e.name, e.content]));
    for (const item of presets ?? []) {
        for (const e of item.entries ?? []) {
            const next = defaults.get(e.name);
            if (!next || e.content === next) continue;
            if (previous.get(e.name) === e.content ||
                (e.name === perspectiveName && matchesPriorPerspective(e.content, next))) e.content = next;
        }
    }
}
