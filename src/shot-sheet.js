// The sheet is a visible storyboard in the LLM log. The drawing API only
// receives captions from the following <image>, even for older presets.
export function sheetRules(pov) {
    const viewer = pov ? `
<viewer_frame>观察者：用“我”写本镜姿势。视线：从双眼所在位置看向哪个端点。自身入画：写可见部位、从哪条边入画和动作，并填对应人物层编号。看得见自己的肢体或接触处时按实际范围登记，包括边缘局部。纯旁观填无，只有视角。此块只标机位与裁切，本身不计人数。</viewer_frame>` : '';
    return `分镜设计稿。一个 images 根节点里，每镜先写 image_think，闭合后紧接同级 image。设计稿只记录这张静止画面中可画出的事实，中文短句，按以下顺序排版。
<shot_design>
定格瞬间：P 行号｜摘录包含动作主体与对象的连续原文｜定格在一个可见状态。主语沿用原文，观察、听见、发现等词后面另有行动者时，用后者的动作。
机位纵深：眼睛或相机的高度与朝向｜沿视线从近到远列出框内位置、遮挡和视野终点。${pov ? '背景沿我的视线继续向前，留在我身后的人处于画外，转身换镜后重新确定视野。' : ''}
光影范围：光源方向、明暗与照亮的区域。正文限定的视野、光区和遮挡决定能看见什么。
画框边界：焦点与必要接触点｜共同下缘｜相应景别。只照到手与器物就裁在手腕，腰部附近截断用 medium shot，站立人物头脚都入镜用 full shot 或 wide shot。
场地物件：背景及道具归在这里，标明持有人或固定位置。标牌等物件只进入场景，标牌文字交给 Text:。
清晰范围：只列入镜人物，逐人写「画面位置＝从哪里到哪里可见、清晰度」，按同一个画框下缘写清每个人裁到哪里。仅有局部受光或可见时以实际可辨部分为准。空景填无。每份人物资料只展开这里列出的部分。
</shot_design>${viewer}
只有可见的角色才写 person_N，other 表示其他类型的角色。每人一份，按画面顺序从 1 连续编号。首行是「编号｜人物及来源｜计数标签｜英文画面称呼｜位置、身体朝向、清晰范围」。首行的英文称呼就是此人在本镜唯一的绘图称呼。多人优先取 the woman on the left 等位置称呼，局部用 the hand on the left。已建档者按清晰范围附对应 visible 取值。仅手脚为 none，头部出框的躯干为 identity，能辨发型的背影为 identity,hair，正面五官清晰才用 all。
画内轮廓：写一条英文短语，交代本人在画框中的唯一位置、朝向、支撑物和连续可见范围，写出从哪里到哪里，如 head to waist visible。正式 prompt 在计数标签后照用这条短语。
人物资料按可见内容展开。外貌：无档案者仅写原文支持的可见特征。衣着：正文或上一镜有依据且当前可见的服饰与穿戴状态。姿态：身体朝向、重心与支点。手部：左右手各持何物、动作方向和落点。互动：自己的部位与对方编号、部位或共同道具的关系。只有清晰范围包含正脸时才加「表情视线」，写神态与目光落点。
多人互动分别写清每人的动作，区分发起和承接。静态单人可合并短句，局部特写只留实际可见的部位和动作。缺少依据的字段省略。空镜跳过所有 person_N，人数写无。
<shot_summary>
人数标签：按计数标签列出各组的本镜编号，箭头右边写合计。每个编号只归一组，局部和全身同样计一人。
接触关系：用编号和部位标明物品归属与支点，多个接触点分开列。无接触时省略。
画面称呼：按编号摘录 person_N 首行的英文称呼。空镜省略。${pov ? '视角称呼固定为 the viewer，纯旁观时只作视线参照，放在人数分组之外。' : ''}
整体画面：直接写 scene 的完整英文原段。用画面称呼串起人物所处的位置、彼此关系、姿态和动作结果。只写同一瞬间能看见的内容。空景写景物及其空间关系。
补充信息：只列整体画面尚缺的英文短语，分别标 camera、environment、lighting。已经描述完整的部分跳过。例如主段已写清雪地、松林和落日，只需 camera=wide shot。
画面文字：仅在有画内文字时逐字记录。
</shot_summary>
正式 XML 沿用同一份设计稿。整体画面原段填入 scene。按补充信息实际列出的项目生成对应的修饰段。person_N 对应同号 character_N，位置和裁切放在 prompt 开头，外貌、衣着和动作分别对应 appearance、outfit 和 action。个人动作保持各自的支点和接触方向。`;
}

function samplePerson(p, index) {
    const source = p.viewer ? 'viewer' : p.profile ? p.profile.ref + ' visible=' + p.visible : '无档案';
    const header = [index + 1, p.name + ' ' + source, p.type, p.label, p.position].join('｜');
    return [
        `<person_${index + 1}>`, header,
        '画内轮廓：' + p.prompt,
        !p.profile && p.appearance && '外貌：' + p.appearance,
        p.outfit && '衣着：' + p.outfit,
        p.notes,
        `</person_${index + 1}>`,
    ].filter(Boolean).join('\n');
}

export function sampleSheet({ paragraph, quote, moment, camera, bounds, clarity, people, count, contact, scene, observer }) {
    const groups = ['girl', 'boy', 'other'].flatMap(type => {
        const slots = people.flatMap((p, i) => p.type === type ? [i + 1] : []);
        return slots.length ? [type + '[' + slots.join(',') + ']'] : [];
    });
    const slot = people.findIndex(p => p.viewer);
    const viewer = observer ? `
<viewer_frame>
观察者：${observer.pose}
视线：${observer.sight}
自身入画：${slot < 0 ? '无' : observer.crop + '｜人物层 ' + (slot + 1)}
</viewer_frame>` : '';
    return `
<image_think>
<shot_design>
定格瞬间：P${paragraph}｜${quote}｜${moment}
机位纵深：${camera}
光影范围：${scene.lighting}
画框边界：${bounds}
场地物件：${scene.setting ?? scene.environment}
清晰范围：${clarity}
</shot_design>${viewer}
${people.map(samplePerson).join('\n')}
<shot_summary>
人数标签：${groups.join(' ')} → ${count}
接触关系：${contact}
画面称呼：${people.map((p, i) => (i + 1) + ' ' + p.label).join('｜')}${observer && slot < 0 ? '｜视角 the viewer' : ''}
整体画面：${scene.description}
补充信息：${['camera', 'environment', 'lighting'].filter(key => scene[key]).map(key => key + '=' + scene[key]).join('｜')}
</shot_summary>
</image_think>
`;
}
