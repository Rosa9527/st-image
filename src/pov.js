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
    const aliases = profile ? [...new Set([profile.name, ...profile.keywords])].filter(alias =>
        !same(alias, name) && !profiles.some(p => p !== profile && (same(p.name, alias) || p.keywords.some(k => same(k, alias))))) : [];
    return { name, aliases, ref: profile?.ref, type: selected || (types.size === 1 ? [...types][0] : undefined) };
}

// Only substitute unchanged built-in instructions. User entries are never edited.
const externalShots = new Set(['核心事件与主镜头', '选镜与节奏', '景别与机位', '多人互动与站位', '场景构图与光线', '人物分层与动作归属', '构图与动作示例', '分镜自检']);
export function povEntries(active, defaults) {
    return active.filter(entry => !externalShots.has(entry.name) ||
        !defaults.some(e => e.name === entry.name && e.content === entry.content && e.role === entry.role));
}

export const povRules = `第一人称分镜 · 指定人物的双眼就是机位。先按视野筛选，再决定主画面。正文里的“我”、说话人、玩家、行动主角都可能与指定观察者不同。结合前文、称呼和动作确认身份，叙述切换时仍跟随指定人物。设计稿中的“我”始终指指定观察者。
沿正文时间线跟踪观察者的位置、姿势、朝向、视线和遮挡，随移动和转身更新视野。同处一地也可能看不见。只听见、被告知、发生在身后或别处、被挡住的动作都不入选。只看见局部就画局部。转身后才看见结果，就选看见结果的那一刻，行号与短摘取自该处。不得补写转头、透视或切到外部机位来展示画外事件。
选镜偏好、事件重要性和张数上限都只在可见画面中生效。先满足可见的指定取景，再保留眼前最重要的变化，合并重复瞬间，按正文顺序输出。即使只画一张，也跳过看不见的高潮。画外对白可选眼前人的可见反应，观察者自己的表情留在画外。全轮没有可见画面时只返回 <images></images>。
逐镜核对：当时从这双眼睛能看到画中每个人、动作和结果吗？删去画外细节，整镜不可见就跳过。核对动作归属、人数、档案编号和原文锚点，标题和绘图词只写所见。
空间与透视方向：区分主体朝向、动作方向与观察方向。按观察者的姿势和高度，从靠近的一端望向远端。scene_composition 开头写 pov 和人数，scene 沿这条视线描述眼前的画面，camera 再补机位和景别。纵深示例：view from the stern toward the bow, stern bench in foreground, bow in the distance。反向为 view from the bow toward the stern, bow rail in foreground, stern in the distance。只取框内参照，局部特写可止于接触点。连续镜沿用站位，正文发生转向或移动时再更新。
视角与入镜分开记录。观察者看到别人行动时，动作和身体归属于原文里的行动者。例如“我看见旅客扶起站长”画 The traveler supports the stationmaster，观察者只提供视角。俯身、转身、低头只改变 camera 的高度和方向。视线落点是观察者时写 looking at the viewer。纯视角以画内人物为动作主语，例如 The woman in the center looks up at the viewer. 画框里有人接触观察者的身体时，按画面是否看见接触处定层。看见腰带和搭在上面的手，腰带所在的腰侧就属于 viewer 层。手伸向画外时只写 reaching toward the viewer。
纯旁观时只有眼前人物占层。例如看两位女旅客交谈，画面是 pov, 2girls。观察者身体局部进入画框时，按同样的顺序和类型计一人。观察者与其他人物共用连续编号。先打开对应的 character_N，在块内把 viewer 作为首个字段，值为 true，代替档案。接着写 prompt，包含类型、pov, out of frame、可见局部和自己的动作，再闭合同号 character_N。类型沿用本轮指定或剧情中该人的身份，仅身份未知用 other。手入镜可用 pov hands。
观察者的英文称呼始终是 the viewer，自己的物品或身体用 the viewer's，别人的部位用对方的称呼。例如观察者扶住穿蓝衣女士的胳膊，写 The viewer supports the woman in blue by her elbow. 反向则是 The woman in blue supports the viewer by the viewer's elbow. 主动者写自身动作，对方写自己的部位和反应，各自同时进行的动作留在各自层。合适时使用配对标签，例如主动方 source#foot massage、接受方 target#foot massage，双向用 mutual#。易颠倒时用接受方的 uc 排除错误的主动动作。每镜最多五层。`;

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
