export function initSettings(store) {
    store.stImage = {
        enabled: false,
        provider: 'openai',
        openai: { address: '', key: '' },
        webui: { address: 'http://127.0.0.1:7860', key: '' },
        model: 'gpt-image-1',
        size: '1024x1024',
        mode: 'story',
        style: '',
        ...store.stImage,
    };
    return store.stImage;
}

export function mountSettings(settings, actions) {
    const panel = document.createElement('div');
    panel.id = 'st-image';
    panel.className = 'inline-drawer';
    panel.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>ST Image · 剧情插图</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <div class="sti-fields">
                <label class="checkbox_label">
                    <input type="checkbox" name="enabled"> 自动为角色新回复配图
                </label>
                <label>生图接口
                    <select name="provider" class="text_pole">
                        <option value="openai">OpenAI 兼容 · Images</option>
                        <option value="webui">Stable Diffusion · WebUI / Forge</option>
                    </select>
                </label>
                <label>API 地址
                    <input name="address" type="url" class="text_pole" autocomplete="off">
                </label>
                <label>API 密钥
                    <input name="key" type="password" class="text_pole" autocomplete="off" placeholder="无需鉴权时留空">
                </label>
                <label>模型名称
                    <input name="model" class="text_pole" placeholder="服务商提供的生图模型 ID">
                </label>
                <label>图片尺寸
                    <select name="size" class="text_pole">
                        <option value="1024x1024">方图 · 1024 × 1024</option>
                        <option value="1024x1536">竖图 · 1024 × 1536</option>
                        <option value="1536x1024">横图 · 1536 × 1024</option>
                        <option value="512x512">小图 · 512 × 512</option>
                    </select>
                </label>
                <label>取词方式
                    <select name="mode" class="text_pole">
                        <option value="story">整条剧情（优先使用标记）</option>
                        <option value="tag">仅使用 [prompt]…[/prompt]</option>
                    </select>
                </label>
                <label>固定画风与人物特征
                    <textarea name="style" rows="2" class="text_pole" placeholder="可选，例如水彩绘本，黑发旅人，蓝色斗篷"></textarea>
                </label>
                <small>每条回复最多一张。手动配图也会调用生图接口。</small>
                <div class="sti-actions">
                    <button type="button" class="menu_button menu_button_icon" data-action="manual">
                        <i class="fa-solid fa-image"></i> 给最近回复配图
                    </button>
                    <button type="button" class="menu_button" data-action="cancel">取消任务</button>
                </div>
                <small role="status"></small>
            </div>
        </div>`;

    const field = name => panel.querySelector('[name="' + name + '"]');
    function showProvider() {
        const profile = settings[settings.provider];
        field('address').value = profile.address;
        field('address').placeholder = settings.provider === 'webui' ? 'http://127.0.0.1:7860' : 'https://api.example.com/v1';
        field('key').value = profile.key;
        field('model').parentElement.hidden = settings.provider === 'webui';
    }
    for (const name of ['provider', 'model', 'size', 'mode', 'style']) field(name).value = settings[name];
    field('enabled').checked = settings.enabled;
    showProvider();

    panel.addEventListener('input', ({ target }) => {
        const { name, value, checked } = target;
        if (name === 'enabled') {
            settings.enabled = checked;
            if (!checked) actions.cancel();
        } else if (name === 'address' || name === 'key') {
            settings[settings.provider][name] = value;
        } else {
            settings[name] = value;
            if (name === 'provider') showProvider();
        }
        actions.save();
    });
    panel.querySelector('[data-action="manual"]').onclick = actions.manual;
    panel.querySelector('[data-action="cancel"]').onclick = actions.cancel;
    document.querySelector('#extensions_settings2, #extensions_settings').append(panel);

    const status = panel.querySelector('[role="status"]');
    return (text, failed = false) => {
        status.textContent = text;
        if (failed) globalThis.toastr?.error(text, 'ST Image', { escapeHtml: true });
    };
}
