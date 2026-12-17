function switchRow(name, icon, title, hint) {
    return `<label class="sti-quick-row">
        <i class="fa-solid fa-${icon}" aria-hidden="true"></i>
        <span><b>${title}</b><small>${hint}</small></span>
        <input type="checkbox" name="${name}" aria-label="${title}">
    </label>`;
}

export const overviewPanel = `
    <div class="sti-quick">
        ${switchRow('enabled', 'wand-magic-sparkles', '自动分析剧情', '角色回复后生成分镜提示词')}
        ${switchRow('autoDraw', 'image', '自动生成图片', '插入分镜后按顺序逐张绘制')}
        <div class="sti-quick-row">
            <i class="fa-solid fa-layer-group" aria-hidden="true"></i>
            <label for="sti-count"><b>每轮插图上限</b><small>1–10 张</small></label>
            <div class="sti-stepper">
                <button type="button" data-less aria-label="减少一张">−</button>
                <input type="number" name="count" id="sti-count" inputmode="numeric" min="1" max="10" aria-label="每轮插图上限">
                <button type="button" data-more aria-label="增加一张">+</button>
            </div>
        </div>
    </div>
    <label class="sti-notes">
        <span><i class="fa-solid fa-pen" aria-hidden="true"></i>本轮选镜偏好</span>
        <textarea name="notes" rows="2" placeholder="例如，画两人重逢时的眼神特写。"></textarea>
        <small>留空由 AI 选镜。偏好会保留到修改或清空。</small>
    </label>
    <button type="button" data-act="manual" class="sti-primary"
        title="手动分析不受自动分析开关和字数限制。已有分镜时只补画缺图。">
        <i class="fa-solid fa-play" aria-hidden="true"></i> 分析最新剧情 / 续画
    </button>`;

// Route stepper changes through the same validation and save path as typed input.
export function mountStepper(panel) {
    const count = panel.querySelector('#sti-count');
    const less = panel.querySelector('[data-less]');
    const more = panel.querySelector('[data-more]');
    function update() {
        less.disabled = count.valueAsNumber <= Number(count.min);
        more.disabled = count.valueAsNumber >= Number(count.max);
    }
    function step(amount) {
        count.stepUp(amount);
        count.dispatchEvent(new Event('input', { bubbles: true }));
    }
    less.onclick = () => step(-1);
    more.onclick = () => step(1);
    count.addEventListener('input', update);
    count.addEventListener('blur', update);
    update();
}
