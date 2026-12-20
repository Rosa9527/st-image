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
        <div class="sti-quick-row sti-pov">
            <i class="fa-solid fa-eye" aria-hidden="true"></i>
            <div>
                <label for="sti-pov"><b>第一人称模式</b><small>只选指定人物亲眼看到的画面</small></label>
                <div id="sti-viewer-fields" hidden>
                    <input type="text" id="sti-viewer-name" name="povName" maxlength="64" list="sti-viewers" autocomplete="off"
                        aria-label="视角人物" placeholder="视角人名">
                    <select name="povType" aria-label="视角人物类型" title="视角人物类型 · 自动时依据角色档案与剧情">
                        <option value="auto">自动</option><option value="boy">男性</option>
                        <option value="girl">女性</option><option value="other">其他</option>
                    </select>
                </div>
                <datalist id="sti-viewers"></datalist>
            </div>
            <input type="checkbox" id="sti-pov" name="povEnabled" aria-label="第一人称模式" aria-controls="sti-viewer-fields">
        </div>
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

export function mountOverview(panel, settings, getContext) {
    mountStepper(panel);
    const toggle = panel.querySelector('#sti-pov');
    const name = panel.querySelector('#sti-viewer-name');
    const fields = panel.querySelector('#sti-viewer-fields');
    const type = fields.querySelector('select');
    const hints = panel.querySelector('#sti-viewers');
    function sync() {
        fields.hidden = !toggle.checked;
        name.required = toggle.checked;
        panel.querySelector('.sti-pov small').hidden = toggle.checked;
    }
    // Do not carry an explicit override across a change of observer.
    name.addEventListener('input', () => {
        if (type.value === 'auto') return;
        type.value = 'auto';
        type.dispatchEvent(new Event('input', { bubbles: true }));
    });
    toggle.addEventListener('change', () => {
        sync();
        if (toggle.checked && !name.value.trim()) name.focus();
    });
    name.addEventListener('focus', () => {
        const names = new Set([getContext().name1, ...settings.profiles.filter(p => p.enabled !== false).map(p => p.name)]);
        hints.replaceChildren(...[...names].filter(Boolean).map(value => new Option(value, value)));
    });
    sync();
}

// Route stepper changes through the same validation and save path as typed input.
function mountStepper(panel) {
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
