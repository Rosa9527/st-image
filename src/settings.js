import { matchesPriorPerspective, upgradeSceneEntries } from './scene-upgrade.js';
import { overviewPanel, mountOverview } from './overview-ui.js';
import { initPlans, llmDefaults } from './llm-plans.js';
import { mountPlans, plansPanel, thinkingField } from './llm-ui.js';
import { openGallery } from './gallery-ui.js';
import { mountTasks, taskPanel } from './task-ui.js';
import { logPanel, mountLog } from './log-ui.js';
import { clearProgress, showDialog, toast } from './toast.js';
import { mountFilters, filterPanel } from './filter-ui.js';
import { mountProfiles, profilePanel } from './profile-ui.js';
import { mountQuota, quotaPanel } from './quota.js';
import { builtinPreset, perspectiveGuidance, perspectiveName } from './prompt.js';
import { preset, uniqueName } from './presets.js';
import { mountPresets, presetPanel } from './preset-ui.js';

// Historical prefixes are used only to identify unchanged saved entries.
const oldPerspectivePrefix = '仅用于明确为成年人、双方自愿的非写实插画。';
const v092PerspectivePrefix = '仅用于双方均为成人且自愿的非写实插画。';

function upgradeWording(settings) {
    const defaults = builtinPreset().entries;
    const perspective = defaults.find(e => e.name === perspectiveName).content;
    const scene = defaults.find(e => e.name === '场景分类与还原').content;
    const oldScene = scene.replace('性行为如果是当前事件', '成年人之间的性行为如果是当前事件');
    const prefix = settings.version === 9 ? v092PerspectivePrefix : oldPerspectivePrefix;
    for (const preset of settings.presets ?? []) {
        for (const entry of preset.entries ?? []) {
            if (entry.name === perspectiveName && matchesPriorPerspective(entry.content, prefix + perspective)) entry.content = perspective;
            if (settings.version < 9 && entry.name === '场景分类与还原' && entry.content === oldScene) entry.content = scene;
        }
    }
}

// Only update the shipped v0.8.1 rule. The user's switch and other edits survive.
function upgradePerspective(settings) {
    const oldWords = '体内射精, 體內射精, 内射, 內射, 射在体内, 射入体内, 射进体内, 射在體內, 射入體內, 射進體內, creampie, internal ejaculation';
    const next = builtinPreset().entries.find(e => e.name === perspectiveName);
    const oldGuidance = oldPerspectivePrefix + perspectiveGuidance;
    for (const item of settings.presets) {
        for (const rule of item.entries) {
            if (rule.name !== perspectiveName || !matchesPriorPerspective(rule.content, oldGuidance) ||
                rule.triggerMode !== 'trigger' || rule.triggerWords !== oldWords || rule.andTriggerWords) continue;
            Object.assign(rule, { content: next.content, triggerMode: 'always', triggerWords: '' });
        }
    }
}

function upgradeDirector(settings) {
    const next = builtinPreset();
    const library = settings.presets ??= [];
    // v0.8.0 shipped these same always-on entries without the experimental rule.
    const prior = JSON.stringify(next.entries.filter(e => e.name !== perspectiveName));
    // v0.5–0.7 persisted complete copies of the editor's 11 default entries.
    // Match their serialized contents, including order, roles and switches.
    const index = library.findIndex(item => {
        if (item.name === '内置分镜 · V5 Full 2.0') {
            return JSON.stringify(preset(item.name, item.entries).entries) === prior;
        }
        if (item.name !== '内置分镜 · V5 Full' || item.entries?.length !== 11) return false;
        const text = JSON.stringify(preset(item.name, item.entries).entries);
        return text.length === 3148 && Array.from(text).reduce((h, c) =>
            (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0) === -547239332;
    });
    next.name = uniqueName(library, next.name);
    if (index >= 0) {
        Object.assign(next.fixed, library[index].fixed);
        library[index] = next;
    } else {
        library.push(next);
    }
    settings.presetIndex ??= 0;
}

export function initSettings(store) {
    const previous = store.stImage;
    if (previous?.presets) upgradeSceneEntries(previous.presets);
    if (previous?.version >= 4 && previous.version <= 9) upgradeWording(previous);
    if (previous?.version === 6) {
        upgradePerspective(previous);
        previous.version = 7;
    }
    if (previous?.version === 4 || previous?.version === 5) {
        upgradeDirector(previous);
        previous.version = 7;
        previous.hidePlanning ??= true;
        previous.regexRules ??= [];
    }
    if (previous?.version === 2) {
        // v0.2 persisted the actual preset text, including the untouched default.
        const old = previous.preset || '';
        const isBuiltin = old.length === 443 && Array.from(old).reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0) === 366434215;
        Object.assign(previous, { version: 3, profiles: [], refreshQuota: true, preset: isBuiltin ? '' : old });
    }
    if (previous?.version === 3) {
        const old = previous.preset || '';
        const presets = [builtinPreset()];
        if (old.trim()) presets.push(preset('旧版自定义预设', [{ name: '原分镜预设', content: old, role: 'user' }]));
        Object.assign(previous, { version: 7, hidePlanning: true, regexRules: [], presets, presetIndex: presets.length - 1 });
        delete previous.preset;
    }
    if (previous?.version === 7) {
        // Older versions stored the default even when the user never edited it.
        if (previous.tokens == null || previous.tokens === 8192) previous.tokens = llmDefaults.tokens;
        previous.version = 8;
    }
    if ([8, 9, 10].includes(previous?.version)) {
        previous.version = 10;
        previous.povEnabled ??= false;
        previous.povName ??= '';
        previous.povType ??= 'auto';
        previous.characterXml ??= true;
        previous.sceneXml ??= true;
        return initPlans(previous);
    }
    store.stImage = {
        version: 10, hidePlanning: true, regexRules: [], profiles: [], refreshQuota: true, enabled: false, autoDraw: true, minimum: 0, count: 5, interval: 2,
        depth: 2,
        naiUrl: 'https://image.novelai.net', naiKey: '', effort: 'medium', size: '832x1216', scale: 7, seed: 0,
        povEnabled: false, povName: '', povType: 'auto', characterXml: true, sceneXml: true,
        presets: [builtinPreset()], presetIndex: 0, notes: '', cast: '', style: previous?.style || 'best quality, amazing quality, very aesthetic',
        negative: 'lowres, blurry, bad anatomy, watermark, jpeg artifacts',
        position: null, legacy: previous,
    };
    return initPlans(store.stImage);
}

function initFab(button, settings, save) {
    let start, moved;
    function place(x, y) {
        const left = Math.max(6, Math.min(innerWidth - button.offsetWidth - 6, x));
        const top = Math.max(6, Math.min(innerHeight - button.offsetHeight - 6, y));
        Object.assign(button.style, { left: left + 'px', top: top + 'px' });
        return { x: left / innerWidth, y: top / innerHeight };
    }
    const restore = () => settings.position
        ? place(settings.position.x * innerWidth, settings.position.y * innerHeight)
        : place(innerWidth - button.offsetWidth - 18, innerHeight * 0.62);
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

function mountModels(panel, actions) {
    const button = panel.querySelector('[data-act=models]');
    const model = panel.querySelector('[name=model]');
    const select = panel.querySelector('[data-model-list]');
    const hint = panel.querySelector('[data-model-hint]');
    let version = 0;
    function clear() {
        version++;
        select.replaceChildren();
        select.hidden = true;
        hint.textContent = '';
    }
    select.onchange = () => {
        if (!select.value) return;
        model.value = select.value;
        model.dispatchEvent(new Event('input'));
    };
    model.addEventListener('input', () => { select.value = model.value; });
    button.onclick = () => {
        clear();
        const ticket = version;
        button.disabled = true;
        hint.textContent = '等待拉取模型列表…';
        const accepted = actions.models((names, error, cancelled) => {
            button.disabled = false;
            if (ticket !== version) return;
            if (!names) {
                hint.textContent = error;
                if (!cancelled) toast(error, 'error');
                return;
            }
            select.replaceChildren(new Option('选择模型 · ' + names.length + ' 个', ''),
                ...names.map(name => new Option(name, name)));
            if (names.includes(model.value)) select.value = model.value;
            select.hidden = false;
            hint.textContent = '';
            toast('已拉取 ' + names.length + ' 个模型', 'success');
        });
        if (!accepted) {
            button.disabled = false;
            hint.textContent = '已有拉取任务，请稍后再试';
        }
    };
    return clear;
}

const field = (name, label, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
const area = (name, label, rows = 3) => `<label>${label}<textarea name="${name}" rows="${rows}"></textarea></label>`;
const toggle = (name, label) => `<label class="sti-toggle">${label}<input type="checkbox" name="${name}"></label>`;
const sections = [
    ['总览', 'house', overviewPanel],
    ['LLM', 'pen-nib', `
        ${plansPanel}
        ${field('llmUrl', 'API 地址', 'placeholder="https://api.example.com/v1"')}
        ${field('llmKey', 'API 密钥', 'type="password" autocomplete="off"')}
        <div class="sti-models">
            <div class="sti-row"><label for="sti-model">模型 ID</label><button data-act="models">拉取模型列表</button></div>
            <input id="sti-model" name="model" placeholder="填写模型 ID，或从列表选择">
            <select aria-label="选择模型" data-model-list hidden></select>
            <small data-model-hint aria-live="polite"></small>
        </div>
        ${toggle('proxy', '通过酒馆转发 LLM 请求')}
        ${thinkingField}
        <div class="sti-grid">
            ${field('temperature', '温度', 'type="number" min="0" max="2" step="0.1"')}
            ${field('tokens', '最大输出 Token', 'type="number" min="256" max="65536"')}
        </div>
        <button data-act="test">测试 LLM 连接</button>
        <strong>剧情分析范围</strong>
        <div class="sti-grid">
            ${field('minimum', '最短正文 · 字', 'type="number" min="0" max="50000"')}
            ${field('depth', '额外历史 · 条', 'type="number" min="0" max="20"')}
        </div>
        <small>最短正文只限制自动分析。额外历史用于补充前文，设为 0 时仍会附上本轮玩家输入。</small>`],
    ['NovelAI', 'palette', `
        <strong>NovelAI Diffusion V5 Full</strong>
        ${field('naiUrl', 'NovelAI 地址')}
        ${field('naiKey', '访问令牌', 'type="password" autocomplete="off"')}
        ${quotaPanel}
        ${toggle('refreshQuota', '每张保存后刷新额度')}
        <div class="sti-grid">
            <label>质量档位<select name="effort">
                <option value="medium">Medium · 14 步</option><option value="high">High · 23 步</option>
            </select></label>
            ${field('interval', '生图间隔 · 秒', 'type="number" min="0" max="120" step="0.5"')}
        </div>
        <label>画幅<select name="size">
            <option value="832x1216">竖幅 · 832 × 1216</option>
            <option value="1216x832">横幅 · 1216 × 832</option>
            <option value="1024x1024">方形 · 1024 × 1024</option>
        </select></label>
        <div class="sti-grid">
            ${field('scale', '提示词引导强度', 'type="number" min="1" max="20" step="0.1"')}
            ${field('seed', '种子 · 0 为随机', 'type="number" min="0" max="4294967295"')}
        </div>
        <strong>绘图词格式 · 实验</strong>
        ${toggle('sceneXml', '保留场景 XML 标签')}
        ${toggle('characterXml', '保留角色 XML 标签')}
        <small>可分别保留场景和角色的分段标签。关闭只去掉对应标签，正文保留。重绘也生效。</small>
        <small>Euler Ancestral · 每次一张 · 角色位置自动。生图由浏览器直连。</small>`],
    ['提示词', 'sliders', `
        ${presetPanel}
        <details class="sti-extras"><summary>画风、负面提示词与常驻补充设定</summary>
            ${area('style', '固定画风 · 英文前缀', 2)}
            ${area('negative', '负面提示词', 2)}
            ${area('cast', '常驻补充设定 · 随角色档案发送')}
        </details>`],
    ['角色', 'address-book', profilePanel],
    ['正则', 'filter', filterPanel],
    ['任务', 'list-check', taskPanel],
    ['日志', 'clock-rotate-left', logPanel],
];

export function mountSettings(settings, actions) {
    const panel = document.createElement('dialog');
    panel.className = 'sti-dialog';
    panel.id = 'st-image';
    panel.innerHTML = `<header><b>ST Image</b><span>剧情插图</span>
        <button data-act="gallery"><i class="fa-solid fa-images" aria-hidden="true"></i> 图库</button>
        <button data-act="close" aria-label="关闭">×</button></header>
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
    fab.onclick = () => showDialog(panel);
    const launcher = document.createElement('button');
    launcher.className = 'menu_button menu_button_icon';
    launcher.style.width = '100%';
    launcher.textContent = 'ST Image · 剧情插图';
    launcher.onclick = fab.onclick;
    document.querySelector('#extensions_settings2, #extensions_settings')?.append(launcher);
    const quota = mountQuota(panel, actions.quota);
    mountProfiles(panel, settings, actions, log);
    mountFilters(panel, settings, actions);
    const clearModels = mountModels(panel, actions);
    const inputs = panel.querySelectorAll('[name]');
    for (const el of inputs) {
        if (el.type === 'checkbox') el.checked = settings[el.name];
        else el.value = settings[el.name];
        el.oninput = () => {
            if (el.type === 'number' && (!el.value || !el.validity.valid)) return;
            settings[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? el.valueAsNumber : el.value;
            if (['llmUrl', 'llmKey', 'proxy'].includes(el.name)) clearModels();
            if (['naiUrl', 'naiKey'].includes(el.name)) quota(null);
            actions.save();
        };
        if (el.type === 'number') el.onblur = () => { el.value = settings[el.name]; };
    }
    mountPlans(panel, settings, actions, clearModels);
    mountOverview(panel, settings, actions.getContext);
    bind('close', () => panel.close());
    bind('gallery', () => openGallery(actions.getContext, log));
    bind('tasks', () => tab(sections.findIndex(([label]) => label === '任务')));
    bind('manual', actions.manual);
    bind('test', actions.test);
    const updateTasks = mountTasks(panel, actions, note => {
        log(note);
        toast(note);
    });
    mountPresets(panel, settings, actions, log);
    let last = '就绪';
    let pausedState = false;
    const history = mountLog(panel, () => {
        last = '就绪';
        if (pausedState) status.textContent = '请在任务页恢复队列';
        else if (!fab.classList.contains('busy')) status.textContent = last;
    });
    function log(text, failed = false) {
        history.append(text, failed);
        status.textContent = last = text;
        if (failed) toast(text, 'error');
    }
    function queue({ active, pending, paused, waiting }) {
        if (waiting && !waiting.auto) {
            toast(waiting.name + (paused ? ' · 已排队，请到任务页恢复队列' : ' · 已加入队列'));
        }
        if (!active || active.stopped || paused) clearProgress();
        if (pausedState && !paused) {
            last = '队列已恢复';
            toast(last);
        }
        pausedState = paused;
        updateTasks({ active, pending, paused });
        const progress = active?.progress || '';
        const badge = paused ? '!' : active ? progress || '…' : '';
        fab.querySelector('span').textContent = badge;
        fab.classList.toggle('busy', Boolean(active));
        const state = paused ? '请在任务页恢复队列 · ' + last : active ? [active.status, progress].join(' ') : last;
        status.textContent = state;
    }
    queue({ active: null, pending: [], paused: false });
    return { queue, log, toast, edit, quota, result: history.result, captions: history.captions };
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
    showDialog(panel);
}
