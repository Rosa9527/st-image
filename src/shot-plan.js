// A compact, visible shot list for the entire turn. Only <image> nodes
// become saved prompts. The list and the per-shot sheets are independent.
export function planRules(pov) {
    return `整轮选镜表。通读 Original_Plot 到最后一行，先确定本轮要画的整组插图，再逐镜写细节。将 shot_plan 作为 images 的第一个子元素，只写一次，内容是简短的中文选镜表。只列最终入选的画面。
选镜顺序：${pov ? '先确定指定观察者每一阶段眼前的画面。只从这些画面中选主画面和补充镜头，按可见的选镜偏好和变化的重要性取舍。全轮无可见画面时直接返回 <images></images>。' : '先为本轮选镜偏好中明确指定的可见画面留位，再保证最能表现关键变化的主画面有位置。名额紧时，直接呈现转折或结果，开头的铺垫不能挤掉后文主画面。多条平行事件按重要性取舍。只有一张时只选一个最能满足本轮需求的瞬间。'}
整组节奏：同一动作的连续描述、同一站位的相似反应合成一镜。只有动作阶段、互动关系、可见结果或情绪发生实质变化才另选一镜。换角度、换景别本身不增加张数。最多画到本轮上限，可以少画。先确定入选画面，再按正文发生顺序排列。
跨镜连续性：只登记正文明确且影响多镜的事实。地点、站位、服饰、光线、道具归属中，延续项写一次，变化项用行号交代交接、离场或转向。每镜只继承仍然成立的状态，画框外的人物留在画外，未交代的服装和时段留空。
表内格式：${pov ? '\n视野：指定人物姓名｜P行号 观察位置与视线落点。每个入选瞬间写一项，后续各镜沿用。' : ''}
主画面：P行号｜一句话写最重要的可见变化，必须出现在下方清单中。
连续性：延续项｜P行号 状态变化。单镜或没有跨镜信息时省略。
入选：实际张数
每张一行：序号｜P行号｜原文短摘｜定格画面与本镜新增信息｜景别。短摘沿用 regex 规则，和该镜的 paragraph、regex 一致。同段多镜须有各自不同的原文短摘。
按清单逐行输出，每行对应一张正式 image。全轮只用一对 images 根标签。`;
}

export function samplePlan(frames, pov) {
    const main = frames[0];
    const rows = frames.map(({ paragraph, quote, moment, scene }, i) =>
        [i + 1, 'P' + paragraph, quote, moment, scene.camera.split(',')[0]].join('｜'));
    const sight = pov ? '视野：小周｜' + frames.map(f => 'P' + f.paragraph + ' ' + f.observer.sight).join('｜') + '\n' : '';
    const continuity = frames.length > 1
        ? '\n连续性：站台傍晚侧光｜P3 ' + (pov ? '我收回手，视线移向信号台' : '站长右手压下扳柄')
        : '';
    return `
<shot_plan>
${sight}主画面：P${main.paragraph}｜${main.moment}${continuity}
入选：${frames.length}
${rows.join('\n')}
</shot_plan>
`;
}
