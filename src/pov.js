import { captionTags, characterCaption } from './captions.js';
import { dnaTags } from './profiles.js';

function personType(tag) {
    if (/^(girl|woman|female)$/i.test(tag)) return 'girl';
    if (/^(boy|man|male)$/i.test(tag)) return 'boy';
    if (/^other$/i.test(tag)) return 'other';
}

const same = (a, b) => a.normalize('NFKC').trim().toLowerCase() === b.normalize('NFKC').trim().toLowerCase();

// Resolve only an exact name or an unambiguous alias. Do not send the observer's
// face or hair as a visible character. Keep every other profile's original ref.
export function resolveViewpoint(config, profiles) {
    if (!config.povEnabled) return null;
    const name = config.povName?.trim();
    if (!name) throw new Error('请在总览填写第一人称的视角人物，或关闭第一人称模式');
    const exact = profiles.filter(p => same(p.name, name));
    const candidates = exact.length ? exact : profiles.filter(p => p.keywords.some(k => same(k, name)));
    const profile = candidates.length === 1 ? candidates[0] : null;
    const types = new Set(profile?.dna ? dnaTags(profile).map(personType).filter(Boolean) : []);
    const selected = ['boy', 'girl', 'other'].includes(config.povType) ? config.povType : undefined;
    return { name, ref: profile?.ref, type: selected || (types.size === 1 ? [...types][0] : undefined) };
}

// Only substitute unchanged built-in instructions. User entries are never edited.
const externalShots = new Set(['景别与机位', '多人互动与站位', '场景构图与光线', '人物分层与动作归属', '构图与动作示例']);
export function povEntries(active, defaults) {
    return active.filter(entry => !externalShots.has(entry.name) ||
        !defaults.some(e => e.name === entry.name && e.content === entry.content && e.role === entry.role));
}

export const povRules = `第一人称分镜 · 本轮每一镜必须遵守，优先于其他机位、人数和选镜示例。
以本轮明确指定的视角人物为唯一观察者。结合对话归属、称呼和前文解析“我、你、他”，不要默认观察者就是玩家或叙述者。只改变观看位置，保留原本的行动者、受事者与因果。每幅都从观察者双眼的位置看出去，人物姓名只用于识别，不抄进英文绘图标签。
选镜前先确定观察者此时在哪里、面向谁、能看见什么。按其姿势、距离、高度与遮挡决定取景。优先用视野内的动作、接触点和物品位置还原核心事件。不能切到旁观者、反打、越肩、自拍或俯瞰双方的镜头；不展示观察者本人的脸、背影或全身。即使正文切换叙述人称，视角也不切换。看不到的异地事件、身后动作、内心独白不可直接画，改选同段真实可见的瞬间。没有直呼其名不等于不在场，先用上下文和动作判断。整轮确实没有可见场景时只返回 <images></images>，不得虚构观察者到场。
空间与透视方向 · 逐镜确定眼睛所在位置、视线朝向、最近可见物和远端参照物。区分主体朝向、动作方向与观察方向。from behind 只说明从背面看，from above 只说明俯视，两者都不能单独确定沿哪个方向看。连续镜头沿用原有站位和朝向，只有正文写明移动或转向才改变。景别变化只影响取景范围。
沿纵深取景时，先辨清观察者靠近哪一端。把能区分正反方向的英文短语写进 scene_composition，按观察点、朝向、近景、远景排列，使用具体可见事物作参照。近处通常显得更大，远处沿视线缩短或被遮挡。画面上下左右以观察者为准，不把近端固定在下方。若正文未交代方向，按动作和环境选一个合理机位，后续保持一致。侧向或局部取景只写画内有依据的参照，不为交代远端强行拉远。
方向对照示例：从船尾望向船头可写 view from the stern toward the bow, stern bench in foreground, bow receding into the distance。从船头回望船尾则写 view from the bow toward the stern, bow rail in foreground, stern bench in the distance。只输出本镜正确的一种方向，示例物件不可套入正文。
scene_composition 每镜包含一次独立的 pov 标签，按实际入镜的角色层写 1girl、1boy 等人数，不写 solo。写视线、近远、景别、地点、光线、道具与必要的场景分类。只写画得出的信息。观察者的笑容、目光与对白不可直接画，保留对方在原文中可见的反应。每人的 character_N 以 girl / boy / other 开头，按画面顺序连续编号，合计最多五层。
观察者是否入镜逐镜判断。纯旁观、只有视线或对方看向镜头时，不建观察者层；空景可以没有角色。观察者参与接触且自己的局部可见时，必须单列一个 character_N，计入人数，在其中写 <viewer>true</viewer>，不写 profile 或外貌 DNA。prompt 写类型、pov, out of frame、具体可见局部、从哪里伸入、本人做什么。视角仍在双眼，不能把观察者画成对面的另一个人。观察者类型优先服从本轮指定，未指定才依据档案或正文。other 表示身份类型未知，局部入镜本身不会改变人物类型。手入镜时场景可写 pov hands。口部动作贴近视点时用接触物靠近视点的边缘和可见动作表达，不为展示动作画出观察者整张脸。
动作方向与肢体归属：先分清谁主动、谁承受、接触哪个部位、该部位属于谁。main_action 用 the viewer 和可辨认的另一方写明动作与所有格。相同关系还要分别落实在双方各自的 prompt 中，不能只写在公共层。主动者写本人动作，承受者写自己的部位如何伸向对方、受到什么动作。沿身体把近处的手脚与所属人物连接起来。对方同时在做另一件事时，两件事都要保留，明确其双手、视线与嘴部的实际状态。仅在确实看向观察者时用 looking at viewer。
有合适的交互标签时，主动方写 source#动作，承受方写 target#同一动作，双向才用 mutual#。根据剧情决定方向，观察者也可能是承受方。易颠倒时用承受方自己的 uc 排除错误的主动动作，不要全局排除主事件。自检时交换双方再读，若仍能成立，补足所有格、肢体连接和接触方向。
输出前核对 scene_composition、main_action、character_N 与 visible：若从相反方向看，提示词是否仍然成立？若仍成立且原文可辨方向，补上最能区分近远的可见线索。删除与当前机位相反的角度、被遮挡或裁掉的细节，档案只选可见字段。检查人物数量和动作归属，直接返回 XML。`;

export function povExample(profile, sheet = '') {
    const identity = profile ? `<profile>${profile.ref}</profile><visible>all</visible>` : '';
    return `第一人称格式示例：女性视角人物站在站台上，伸手接站长递来的信。仅示范空间关系、动作归属和格式，勿套用人物或情节。
<images>${sheet}<image><paragraph>2</paragraph><regex>站长把信递到我面前</regex><title_styled>接过来信</title_styled><prompts>
<main_action>The stationmaster extends a letter toward the viewer's outstretched hand.</main_action>
<scene_composition>pov, 1boy, 1girl, pov hands, facing the stationmaster, focus on the letter in the foreground, stationmaster behind the letter, upper body, train platform, evening light</scene_composition>
<character_1>${identity}<prompt>boy, station uniform, facing viewer, extending a letter toward the viewer, gentle smile</prompt></character_1>
<character_2><viewer>true</viewer><prompt>girl, pov, out of frame, hand only, reaching for the letter held by the stationmaster</prompt></character_2>
</prompts></image></images>
动作方向对照（仅展示同一镜的部分字段，不套用情节）：男观察者给正在读书的女士按摩右脚。她的脚靠近视点，观察者的双手入镜。
<main_action>The male viewer massages the seated woman's right foot with both hands while she reads.</main_action>
<character_1><prompt>girl, seated, target#foot massage, her right leg extended toward the viewer, her right foot resting in the viewer's hands, holding a book with both hands, reading</prompt><uc>massaging another person's foot</uc></character_1>
<character_2><viewer>true</viewer><prompt>boy, pov, out of frame, hands only, source#foot massage, both hands pressing the woman's sole in the foreground</prompt></character_2>`;
}

// Keep the POV participant in a normal NovelAI character slot. Never attach
// their portrait DNA, even if a model also returned their profile reference.
export function viewerCaption(prompt, viewpoint) {
    const parts = captionTags(prompt);
    const type = viewpoint.type || personType(parts[0]) || 'other';
    const details = parts.filter(tag => !personType(tag) && !/^(?:pov|solo|full body|portrait|out of frame)$/i.test(tag));
    return characterCaption([type, 'pov', 'out of frame', ...details]);
}

export function povPerson(prompt) {
    const parts = captionTags(prompt);
    // The DNA and temporary description may use different labels for the same person.
    const type = parts.map(personType).find(Boolean);
    return type ? characterCaption([type, ...parts.filter(tag => personType(tag) !== type)]) : prompt;
}

// Keep tag edits conservative. Never rewrite action prose, weighted groups or lettering.
export function povComposition(composition, characters, droppedViewer) {
    const recount = droppedViewer || characters.length > 0;
    const tags = captionTags(composition).filter(tag => {
        const id = tag.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
        if (/^(?:pov|first person(?: (?:view|perspective|pov))?|third person(?: (?:view|perspective|pov))?|over (?:the )?shoulder(?: (?:shot|view))?|selfie|solo)$/.test(id)) return false;
        return !recount || !/^\d+\s*(?:(?:girl|boy|other|person|male|female)s?|people|(?:wo)?m[ae]n)$/.test(id);
    });
    const counts = new Map();
    for (const { prompt } of characters) {
        const type = personType(captionTags(prompt)[0]) || 'other';
        counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    const heads = [...counts].map(([type, count]) => count + type + (count > 1 ? 's' : ''));
    return ['pov', ...heads, ...tags].join(', ');
}
