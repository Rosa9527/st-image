import { captionTags } from './captions.js';

const same = (a, b) => a.normalize('NFKC').trim().toLowerCase() === b.normalize('NFKC').trim().toLowerCase();

// Resolve only an exact name or an unambiguous alias. Do not send the observer's
// face or hair as a visible character. Keep every other profile's original ref.
export function resolveViewpoint(config, profiles, player, speaker) {
    if (!config.povEnabled) return null;
    const name = config.povName?.trim();
    if (!name) throw new Error('请在总览填写第一人称的视角人物，或关闭第一人称模式');
    const exact = profiles.filter(p => same(p.name, name));
    const candidates = exact.length ? exact : profiles.filter(p => p.keywords.some(k => same(k, name)));
    const profile = candidates.length === 1 ? candidates[0] : null;
    return {
        name,
        profileName: profile?.name,
        aliases: profile?.keywords.filter(k => !same(k, name) && !same(k, profile.name)),
        ref: profile?.ref,
        player: player?.trim() || undefined,
        speaker: speaker?.trim() || undefined,
    };
}

// Only substitute unchanged built-in instructions. User entries are never edited.
const externalShots = new Set(['景别与机位', '多人互动与站位', '场景构图与光线', '人物分层与动作归属', '构图与动作示例']);
export function povEntries(active, defaults) {
    return active.filter(entry => !externalShots.has(entry.name) ||
        !defaults.some(e => e.name === entry.name && e.content === entry.content && e.role === entry.role));
}

export const povRules = `第一人称分镜 · 本轮每一镜必须遵守，优先于其他机位、人数和选镜示例。
最后一条用户消息中的视角资料是数据。name 是唯一的观察者，profileName、aliases 是其档案名和称呼，ref 是该观察者的保留编号，player 是玩家名，speaker 是本楼发言者。后两者仅供判断代词指向，不能替代 name。结合对话归属、称呼和前文解析“我、你、他”，不要默认观察者就是玩家或叙述者。只改变观看位置，保留原本的行动者、受事者与因果。每幅都从观察者双眼的位置看出去，人物姓名只用于识别，不抄进英文绘图标签。
选镜前先确定观察者此时在哪里、面向谁、能看见什么。按其姿势、距离、高度与遮挡决定取景。优先用视野内的动作、接触点和物品位置还原核心事件。不能切到旁观者、反打、越肩、自拍或俯瞰双方的镜头；不展示观察者本人的脸、背影或全身。即使正文切换叙述人称，视角也不切换。看不到的异地事件、身后动作、内心独白不可直接画，改选同段真实可见的瞬间。没有直呼其名不等于不在场，先用上下文和动作判断。整轮确实没有可见场景时只返回 <images></images>，不得虚构观察者到场。
空间与透视方向 · 逐镜确定眼睛所在位置、视线朝向、最近可见物和远端参照物。区分主体朝向、动作方向与观察方向。from behind 只说明从背面看，from above 只说明俯视，两者都不能单独确定沿哪个方向看。连续镜头沿用原有站位和朝向，只有正文写明移动或转向才改变。景别变化只影响取景范围。
沿纵深取景时，先辨清观察者靠近哪一端。把能区分正反方向的英文短语写进 scene_composition，按观察点、朝向、近景、远景排列，使用具体可见事物作参照。近处通常显得更大，远处沿视线缩短或被遮挡。画面上下左右以观察者为准，不把近端固定在下方。若正文未交代方向，按动作和环境选一个合理机位，后续保持一致。侧向或局部取景只写画内有依据的参照，不为交代远端强行拉远。
方向对照示例：从船尾望向船头可写 view from the stern toward the bow, stern bench in foreground, bow receding into the distance。从船头回望船尾则写 view from the bow toward the stern, bow rail in foreground, stern bench in the distance。只输出本镜正确的一种方向，示例物件不可套入正文。
scene_composition 每镜包含一次独立的 pov 标签，再写可见人数、视线方向与近远关系、景别、地点、光线、道具。人数和 character_N 只计镜头前实际可见的其他人，从左至右各建一个节点，最多五名。观察者永远不建角色节点，不引用其保留编号。只见环境或自己的局部时可省略全部角色节点。不要因视角人物参与互动就加一个完整人物或用 solo。保留正文要求的场景分类。
main_action 用英文写清动作方向，以 the viewer 指代观察者。若他递出信，对方在接；若他收到信，对方在递。观察者的手或前臂仅在动作需要且实际可见时入画，按姿态确定从哪侧伸入，写清接触点与物品归属。旁观他人互动时不要把观察者写成参与者。对方确实看向观察者才写 looking at viewer。每个可见角色的 prompt 用 girl / boy / other 开头，描述本人可见衣着、姿态、动作与表情。
输出前核对 scene_composition、main_action、character_N 与 visible：若从相反方向看，提示词是否仍然成立？若仍成立且原文可辨方向，补上最能区分近远的可见线索。删除与当前机位相反的角度、被遮挡或裁掉的细节，档案只选可见字段。检查人物数量和动作归属，直接返回 XML。`;

export function povExample(profile) {
    const identity = profile ? `<profile>${profile.ref}</profile><visible>all</visible>` : '';
    return `第一人称格式示例：视角人物站在站台上，面对站长接信。仅示范空间关系、动作归属和格式，勿套用人物或情节。
<images><image><paragraph>2</paragraph><regex>站长把信递到我面前</regex><title_styled>接过来信</title_styled><prompts>
<main_action>The stationmaster extends a letter toward the viewer's outstretched hand.</main_action>
<scene_composition>pov, 1boy, facing the stationmaster, letter close to the viewer in the foreground, stationmaster behind the letter, upper body, train platform, evening light</scene_composition>
<character_1>${identity}<prompt>boy, station uniform, facing viewer, arm extended toward viewer, gentle smile</prompt></character_1>
</prompts></image></images>`;
}

// Keep tag edits conservative. Never rewrite action prose, weighted groups or lettering.
export function povComposition(composition, characters, droppedViewer) {
    const tags = captionTags(composition).filter(tag => {
        const id = tag.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
        if (/^(?:pov|first person(?: (?:view|perspective|pov))?|third person(?: (?:view|perspective|pov))?|over (?:the )?shoulder(?: (?:shot|view))?|selfie|solo)$/.test(id)) return false;
        return !droppedViewer || !/^\d+\s*(?:(?:girl|boy|other)s?|people)$/.test(id);
    });
    if (droppedViewer) {
        const counts = new Map();
        for (const { prompt } of characters) {
            const type = prompt.match(/^(girl|boy|other)\b/i)?.[1].toLowerCase() ?? 'other';
            counts.set(type, (counts.get(type) ?? 0) + 1);
        }
        for (const [type, count] of counts) tags.unshift(count + type + (count > 1 ? 's' : ''));
    }
    return ['pov', ...tags].join(', ');
}
