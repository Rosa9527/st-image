// The sheet is a visible storyboard in the LLM log. The drawing API only
// receives captions from the following <image>, even for older presets.
export function sheetRules(pov) {
    const viewer = pov ? `
<viewer_frame>观察者：本镜视角人物与姿势。视线：从双眼所在位置看向哪个端点。自身入画：写可见部位、从哪条边入画和动作，并填对应人物层编号。纯旁观填无，只有视角。此块只标机位与裁切，本身不计人数。</viewer_frame>` : '';
    return `分镜设计稿。一个 images 根节点里，每镜先写 image_think，闭合后紧接同级 image。设计稿只记录这张静止画面中可画出的事实，中文短句，按以下顺序排版。
<shot_design>
定格瞬间：P 行号｜画面主题与此刻发生的事件。相邻镜以新出现的可见状态区分。
机位纵深：眼睛或相机的高度与朝向｜沿视线从近到远的空间参照、左右位置与遮挡。人物移动方向另写在本人动作里。
光影范围：光源方向、明暗与照亮的区域。正文限定的视野、光区和遮挡决定能看见什么。
画框边界：一个焦点与必须同框的接触点｜边缘裁到哪里｜景别。只照到手和器物就裁在手腕，视野从脚边延伸到脸部则按实际纵深取景。
场地物件：框内背景与关键物件此刻的状态。连续动作选定一个静止结果。
清晰范围：逐人写「人物＝画框内能辨认的部位」，以框内、受光、未遮挡三者的交集为准。空景填无。每份人物资料只展开这里列出的部分。
</shot_design>${viewer}
每个可见人物各写一个 person_N，按画面顺序从 1 连续编号。首行是「编号｜人物及来源｜计数标签｜英文画面称呼｜位置、身体朝向、清晰范围」。同装束用左右或姿势区分，局部用 the hand on the left 等称呼。已建档者按清晰范围附对应 visible 取值。仅手脚为 none，头部出框的躯干为 identity，能辨发型的背影为 identity,hair，正面五官清晰才用 all。
人物资料按可见内容展开。外貌：无档案者仅写原文支持的可见特征。衣着：正文或上一镜有依据且当前可见的服饰与穿戴状态。姿态：身体朝向、重心与支点。手部：左右手各持何物、动作方向和落点。互动：自己的部位与对方编号、部位或共同道具的关系。只有清晰范围包含正脸时才加「表情视线」，写神态与目光落点。
多人互动分别写清每人的动作，区分发起和承接。静态单人可合并短句，局部特写只留实际可见的部位和动作。缺少依据的字段省略。空镜跳过所有 person_N，人数写无，动作写景物状态。
<shot_summary>
人数标签：按计数标签列出各组的本镜编号，箭头右边写合计。每个编号只归一组，局部和全身同样计一人。
接触关系：用编号和部位标明物品归属与支点，多个接触点分开列。无接触时省略。
动作归属：用上面的英文称呼写一句此刻同时成立的主事件，明确动作主体、动作对象与部位归属。
画面文字：仅在有画内文字时逐字记录。
</shot_summary>
正式 XML 沿用同一份设计稿。动作归属原句填 main_action。取景与焦点写入 camera，近远位置和遮挡写入 layout，场地物件写入 environment，光影范围写入 lighting。person_N 对应同号 character_N，位置和裁切放在 prompt 开头，外貌、衣着和动作分别对应 appearance、outfit 和 action。个人动作保持各自的支点和接触方向。`;
}

function samplePerson(p, index) {
    const source = p.viewer ? 'viewer' : p.profile ? p.profile.ref + ' visible=' + p.visible : '无档案';
    const header = [index + 1, p.name + ' ' + source, p.type, p.label, p.position].join('｜');
    return [
        `<person_${index + 1}>`, header,
        !p.profile && p.appearance && '外貌：' + p.appearance,
        p.outfit && '衣着：' + p.outfit,
        p.notes,
        `</person_${index + 1}>`,
    ].filter(Boolean).join('\n');
}

export function sampleSheet({ paragraph, moment, camera, bounds, clarity, people, count, contact, main, scene, observer }) {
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
定格瞬间：P${paragraph}｜${moment}
机位纵深：${camera}
光影范围：${scene.lighting}
画框边界：${bounds}
场地物件：${scene.environment}
清晰范围：${clarity}
</shot_design>${viewer}
${people.map(samplePerson).join('\n')}
<shot_summary>
人数标签：${groups.join(' ')} → ${count}
接触关系：${contact}
动作归属：${main}
</shot_summary>
</image_think>
`;
}
