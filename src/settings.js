import { mountProfiles, profilePanel } from './profile-ui.js';
import { mountQuota, quotaPanel } from './quota.js';
import { director, importPreset } from './prompt.js';

export function initSettings(store) {
    const previous = store.stImage;
    if (previous?.version === 3) return previous;
    if (previous?.version === 2) {
        // v0.2 persisted the actual preset text, including the untouched default.
        const old = previous.preset || '';
        const isBuiltin = old.length === 443 && Array.from(old).reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0) === 366434215;
        Object.assign(previous, { version: 3, profiles: [], refreshQuota: true, preset: isBuiltin ? '' : old });
        return previous;
    }
    store.stImage = {
        version: 3, profiles: [], refreshQuota: true, enabled: false, autoDraw: true, minimum: 0, count: 5, interval: 2,
        llmUrl: '', llmKey: '', model: '', proxy: true, depth: 2, temperature: 0.5, tokens: 8192,
        naiUrl: 'https://image.novelai.net', naiKey: '', effort: 'medium', size: '832x1216', scale: 7, seed: 0,
        preset: '', notes: '', cast: '', style: previous?.style || 'best quality, amazing quality, very aesthetic',
        negative: 'lowres, blurry, bad anatomy, watermark, jpeg artifacts',
        position: null, legacy: previous,
    };
    return store.stImage;
}

function initFab(button, settings, save) {
    let start, moved;
    function place(x, y) {
        const left = Math.max(6, Math.min(innerWidth - 54, x));
        const top = Math.max(6, Math.min(innerHeight - 54, y));
        Object.assign(button.style, { left: left + 'px', top: top + 'px' });
        return { x: left / innerWidth, y: top / innerHeight };
    }
    const restore = () => settings.position
        ? place(settings.position.x * innerWidth, settings.position.y * innerHeight)
        : place(innerWidth - 68, innerHeight * 0.62);
    restore();
    window.addEventListener('resize', restore);
    button.onpointerdown = e => {
        if (!e.isPrimary) return;
        start = { x: e.clientX, y: e.clientY, left: button.offsetLeft, top: button.offsetTop };
        moved = false;
        button.setPointerCapture(e.pointerId);
    };
    button.onpointermove = e => {
        if (!e.isPrimary || !start) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        settings.position = place(start.left + dx, start.top + dy);
    };
    button.onpointercancel = button.onpointerup = () => {
        if (moved) save();
        start = null;
    };
    button.addEventListener('click', e => {
        if (e.detail && moved) e.stopImmediatePropagation();
    });
}

const field = (name, label, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
const area = (name, label, rows = 3) => `<label>${label}<textarea name="${name}" rows="${rows}"></textarea></label>`;
const toggle = (name, label) => `<label class="sti-toggle">${label}<input type="checkbox" name="${name}"></label>`;
const sections = [
    ['总览', 'house', `
        ${toggle('enabled', '自动分析角色新回复')}
        ${toggle('autoDraw', '插入分镜后自动绘制')}
        <div class="sti-grid">
            ${field('count', '每轮上限 · 张', 'type="number" min="1" max="10"')}
            ${field('minimum', '最短正文 · 字', 'type="number" min="0" max="50000"')}
            ${field('interval', '生图间隔 · 秒', 'type="number" min="0" max="120" step="0.5"')}
            ${field('depth', '额外历史 · 条', 'type="number" min="0" max="20"')}
        </div>
        ${area('notes', '本轮选镜偏好', 2)}
        <small>手动分析不受开关和字数限制。已有分镜时，只补画缺失的图片。</small>
        <button data-act="manual" class="sti-primary"><i class="fa-solid fa-wand-magic-sparkles"></i> 分析最新剧情 / 续画</button>
        ${quotaPanel}`],
    ['LLM', 'pen-nib', `
        <strong>剧情分析 · Chat Completions</strong>
        ${field('llmUrl', 'API 地址', 'placeholder="https://api.example.com/v1"')}
        ${field('llmKey', 'API 密钥', 'type="password" autocomplete="off"')}
        ${field('model', '模型 ID', 'placeholder="填写文本模型名称"')}
        ${toggle('proxy', '通过酒馆转发 LLM 请求')}
        <div class="sti-grid">
            ${field('temperature', '温度', 'type="number" min="0" max="2" step="0.1"')}
            ${field('tokens', '最大输出 Token', 'type="number" min="256" max="65536"')}
        </div>
        <button data-act="test">测试 LLM 连接</button>`],
    ['NovelAI', 'palette', `
        <strong>NovelAI Diffusion V5 Full</strong>
        ${field('naiUrl', 'NovelAI 地址')}
        ${field('naiKey', '访问令牌', 'type="password" autocomplete="off"')}
        ${quotaPanel}
        ${toggle('refreshQuota', '每张保存后刷新额度')}
        <label>质量档位<select name="effort">
            <option value="medium">Medium · 14 步</option><option value="high">High · 23 步</option>
        </select></label>
        <label>画幅<select name="size">
            <option value="832x1216">竖幅 · 832 × 1216</option>
            <option value="1216x832">横幅 · 1216 × 832</option>
            <option value="1024x1024">方形 · 1024 × 1024</option>
        </select></label>
        <div class="sti-grid">
            ${field('scale', '提示词引导强度', 'type="number" min="1" max="20" step="0.1"')}
            ${field('seed', '种子 · 0 为随机', 'type="number" min="0" max="4294967295"')}
        </div>
        <small>Euler Ancestral · 每次一张 · 角色位置自动。生图由浏览器直连。</small>`],
    ['提示词', 'sliders', `
        ${area('style', '固定画风 · 英文前缀', 2)}
        ${area('negative', '负面提示词', 2)}
        ${area('cast', '常驻补充设定 · 每轮发送，按需填写')}
        ${area('preset', '分镜预设 · 可编辑', 7)}
        <div class="sti-actions">
            <button data-act="import">导入 JSON</button><button data-act="export">导出</button>
            <button data-act="reset">恢复内置</button>
        </div>
        <input type="file" accept=".json" hidden>
        <small>可导入 st-chatu8 上下文预设中的已启用文本条目。插件自动补充段落编号和 XML 格式约定。</small>`],
    ['角色', 'address-book', profilePanel],
    ['任务', 'list-check', `
        <strong>串行队列</strong><div data-tasks>暂无任务</div>
        <div class="sti-actions">
            <button data-act="stop">停止当前</button><button data-act="cancel">全部停止</button>
            <button data-act="resume" class="sti-primary" hidden>恢复队列</button>
        </div>
        <small>停止后将丢弃正在生成的结果，等待请求结束。失败时队列暂停，确认服务端未在生成后再恢复。回到总览可续画未完成的镜头。</small>`],
    ['日志', 'clock-rotate-left', `
        <strong>最近活动</strong><div data-log></div>
        <details><summary>上次 LLM 原始输出</summary><pre></pre></details>`],
];

export function mountSettings(settings, actions) {
    const panel = document.createElement('dialog');
    panel.className = 'sti-dialog';
    panel.id = 'st-image';
    panel.innerHTML = `<header><b>ST Image</b><span>剧情插图</span><button data-act="close" aria-label="关闭">×</button></header>
        <nav>${sections.map(([label, icon], i) => `<button data-tab="${i}"><i class="fa-solid fa-${icon}"></i>${label}</button>`).join('')}</nav>
        <main>${sections.map(([, , html]) => `<section>${html}</section>`).join('')}</main>
        <footer><span role="status">就绪</span><button data-act="tasks">任务 ›</button></footer>`;
    const fab = document.createElement('button');
    fab.id = 'sti-fab';
    fab.title = 'ST Image · 剧情插图';
    fab.setAttribute('aria-label', fab.title);
    fab.innerHTML = '<i class="fa-solid fa-feather-pointed"></i><span></span>';
    document.body.append(panel, fab);
    const $ = selector => panel.querySelector(selector);
    const bind = (name, handler) => { $(`[data-act="${name}"]`).onclick = handler; };
    const status = $('[role=status]');
    function tab(n) {
        panel.querySelectorAll('[data-tab]').forEach((el, i) => el.setAttribute('aria-pressed', String(i === n)));
        panel.querySelectorAll('section').forEach((el, i) => el.hidden = i !== n);
        $('main').scrollTop = 0;
    }
    for (const btn of panel.querySelectorAll('[data-tab]')) btn.onclick = () => tab(Number(btn.dataset.tab));
    tab(0);
    initFab(fab, settings, actions.save);
    fab.onclick = () => panel.showModal();
    const launcher = document.createElement('button');
    launcher.className = 'menu_button menu_button_icon';
    launcher.style.width = '100%';
    launcher.textContent = 'ST Image · 剧情插图';
    launcher.onclick = fab.onclick;
    document.querySelector('#extensions_settings2, #extensions_settings')?.append(launcher);
    const quota = mountQuota(panel, actions.quota);
    mountProfiles(panel, settings, actions, log);
    const inputs = panel.querySelectorAll('[name]');
    for (const el of inputs) {
        if (el.type === 'checkbox') el.checked = settings[el.name];
        else el.value = el.name === 'preset' ? settings.preset || director : settings[el.name];
        el.oninput = () => {
            if (el.type === 'number' && (!el.value || !el.validity.valid)) return;
            settings[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? el.valueAsNumber : el.value;
            if (el.name === 'preset' && el.value === director) settings.preset = '';
            if (['naiUrl', 'naiKey'].includes(el.name)) quota(null);
            actions.save();
        };
        if (el.type === 'number') el.onblur = () => { el.value = settings[el.name]; };
    }
    bind('close', () => panel.close());
    bind('tasks', () => tab(5));
    bind('manual', actions.manual);
    bind('test', actions.test);
    bind('stop', () => { actions.cancel(false); log('已请求停止当前任务'); });
    bind('cancel', () => { actions.cancel(true); log('已停止全部任务'); });
    bind('resume', actions.resume);
    const preset = $('[name=preset]');
    const changePreset = text => {
        preset.value = text;
        preset.oninput();
        log('分镜预设已更新');
    };
    bind('reset', () => { if (confirm('用内置预设替换当前分镜预设？')) changePreset(director); });
    bind('export', () => {
        const link = document.createElement('a');
        const data = { entries: [{ enabled: true, name: '分镜预设', role: 'system', content: settings.preset.trim() || director }] };
        link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        link.download = 'st-image-preset.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
    const file = $('[type=file]');
    bind('import', () => file.click());
    file.onchange = async () => {
        if (!file.files.length) return;
        try { changePreset(importPreset(JSON.parse(await file.files[0].text()))); }
        catch (e) { log(e.message, true); }
        finally { file.value = ''; }
    };
    let last = '就绪';
    let pausedState = false;
    function log(text, failed = false) {
        const row = document.createElement('div');
        row.textContent = new Date().toLocaleTimeString() + '  ' + text;
        $('[data-log]').prepend(row);
        if ($('[data-log]').childElementCount > 60) $('[data-log]').lastChild.remove();
        status.textContent = last = text;
        if (failed) globalThis.toastr?.error(text, 'ST Image', { escapeHtml: true });
    }
    function queue({ active, pending, paused }) {
        if (pausedState && !paused) last = '队列已恢复';
        pausedState = paused;
        $('[data-act=resume]').hidden = !paused;
        const progress = active?.progress || '';
        const badge = paused ? '!' : active ? progress || '…' : '';
        fab.querySelector('span').textContent = badge;
        fab.classList.toggle('busy', Boolean(active));
        const state = paused ? '请在任务页恢复队列 · ' + last : active ? [active.status, progress].join(' ') : last;
        status.textContent = state;
        const list = [active, ...pending].filter(Boolean).map(job => job.name + ' · ' + job.status);
        $('[data-tasks]').textContent = list.join('\n') || '暂无等待任务';
    }
    return { queue, log, edit, quota, result: text => { $('pre').textContent = text; } };
}

function edit(shot, saved, submit) {
    const panel = document.createElement('dialog');
    panel.className = 'sti-dialog sti-editor';
    panel.innerHTML = `<header><b>编辑分镜</b><button aria-label="关闭">×</button></header>
        <main><section>${area('scene', '场景与构图', 4)}
        ${shot.characters.map((_, i) => area('c' + i, '角色 ' + (i + 1)) + area('u' + i, '角色负面词', 1)).join('')}
        <small></small><button class="sti-primary">${saved ? '重绘这张' : '绘制这张'}</button></section></main>`;
    const fields = panel.querySelectorAll('textarea');
    fields[0].value = shot.scene;
    shot.characters.forEach((c, i) => {
        fields[i * 2 + 1].value = c.prompt;
        fields[i * 2 + 2].value = c.uc || '';
    });
    panel.querySelector('small').textContent = saved ? '上次种子 ' + saved.seed + ' · 重绘成功后替换' : '将使用当前 NovelAI 设置';
    panel.querySelector('header button').onclick = () => panel.close();
    panel.querySelector('.sti-primary').onclick = () => {
        if (![...fields].every((el, i) => (i > 0 && i % 2 === 0) || el.value.trim())) return;
        submit({ ...shot, scene: fields[0].value.trim(), characters: shot.characters.map((_, i) => ({
            prompt: fields[i * 2 + 1].value.trim(), uc: fields[i * 2 + 2].value.trim(),
        })) });
        panel.close();
    };
    panel.onclose = () => panel.remove();
    document.body.append(panel);
    panel.showModal();
}
