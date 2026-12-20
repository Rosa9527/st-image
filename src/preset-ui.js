import { upgradeSceneEntries } from './scene-upgrade.js';
import { showDialog, toast } from './toast.js';
import { builtinPreset, compilePrompt } from './prompt.js';
import { entry, exportPreset, fixed, importPresets, preset, roles, uniqueName } from './presets.js';
import { reply, prepareStory } from './story.js';

export const presetPanel = `
    <div class="sti-presets">
        <div class="sti-row">
            <select data-pick aria-label="分镜预设"></select>
            <button data-preview><i class="fa-solid fa-eye"></i> 预览</button>
        </div>
        <div class="sti-actions">
            <button data-manage aria-expanded="false">管理预设</button>
            <button data-import>导入 JSON</button><button data-export>导出</button>
            <input type="file" accept=".json" hidden>
        </div>
        <div class="sti-actions sti-tools" hidden>
            <button data-create>新建</button><button data-copy>复制</button><button data-rename>改名</button>
            <button data-reset>恢复内置</button><button data-remove>删除预设</button>
        </div>
        <div class="sti-row">
            <strong>分镜条目 <small data-count></small></strong>
            <button data-add class="sti-primary">＋ 添加条目</button>
        </div>
        <div class="sti-rules"></div>
        <strong>固定条目 <small>仅可开关</small></strong>
        <div class="sti-fixed"></div>
        <small>正文、张数上限和 XML 格式始终生效。点击条目可编辑，拖动或用箭头调整顺序。</small>
    </div>`;

function modal(title, content) {
    const box = document.createElement('dialog');
    box.className = 'sti-dialog sti-rule-modal';
    box.innerHTML = `<header><b></b><button aria-label="关闭">×</button></header><main>${content}</main>`;
    box.querySelector('b').textContent = title;
    box.querySelector('button').onclick = () => box.close();
    document.body.append(box);
    box.onclose = () => box.remove();
    showDialog(box);
    return box;
}

function editor(data, commit) {
    const box = modal(data ? '编辑条目' : '添加条目', `<form>
        <label>条目名称<input required data-title placeholder="例如 雨夜光影"></label>
        <div class="sti-grid">
            <label>消息身份<select data-role>
                <option value="system">系统 · System</option>
                <option value="user">用户 · User</option>
                <option value="assistant">助手 · Assistant</option>
            </select></label>
            <label>触发方式<select data-mode>
                <option value="always">常驻</option><option value="trigger">关键词</option>
            </select></label>
        </div>
        <div data-conditions>
            <label>触发词 · 命中任一<input data-words placeholder="下雨，雨夜"></label>
            <label>且命中以下任一 · 可选<input data-and placeholder="街道，车站"></label>
            <small>只匹配最新回复正文，多个词用逗号或顿号分隔。</small>
        </div>
        <label>提示词内容<textarea required rows="9" data-text></textarea></label>
        <details><summary>插入动态内容</summary>
            <small>未指定位置时由插件自动补充。关闭固定条目后，对应内容不再发送。</small>
            <div class="sti-actions"></div>
        </details>
        <span role="alert"></span>
        <div class="sti-actions">
            <button type="button" data-drop>删除</button><button type="button" data-duplicate>复制</button>
            <button type="submit" class="sti-primary">保存条目</button>
        </div>
    </form>`);
    const $ = key => box.querySelector('[data-' + key + ']');
    const draft = data ?? entry({ role: 'system', name: '' });
    const text = $('text');
    $('title').value = data?.name ?? '';
    $('role').value = draft.role;
    $('mode').value = draft.triggerMode;
    $('words').value = draft.triggerWords;
    $('and').value = draft.andTriggerWords;
    text.value = draft.content;
    $('mode').onchange = () => { $('conditions').hidden = $('mode').value !== 'trigger'; };
    $('mode').onchange();
    for (const key of ['上下文', '角色启用列表', '正文', '用户需求']) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = '{{' + key + '}}';
        b.onclick = () => {
            text.setRangeText(b.textContent, text.selectionStart, text.selectionEnd, 'end');
            text.focus();
        };
        box.querySelector('details .sti-actions').append(b);
    }
    $('drop').hidden = $('duplicate').hidden = !data;
    $('drop').onclick = () => {
        if (confirm('删除条目「' + data.name + '」？')) {
            commit(null);
            box.close();
        }
    };
    function submit(copy) {
        const next = entry({
            name: $('title').value, content: text.value, role: $('role').value,
            enabled: draft.enabled, triggerMode: $('mode').value,
            triggerWords: $('words').value, andTriggerWords: $('and').value,
        });
        if (!$('title').value.trim() || !next.content.trim() || (next.triggerMode === 'trigger' && !next.triggerWords.trim())) {
            box.querySelector('[role=alert]').textContent = '请检查名称、内容和触发词是否已填写';
            return;
        }
        if (copy) next.name += ' · 副本';
        commit(next, copy);
        box.close();
    }
    $('duplicate').onclick = () => submit(true);
    box.querySelector('form').onsubmit = e => { e.preventDefault(); submit(false); };
    $('title').focus();
}

async function showPreview(settings, { chat }) {
    const id = chat.findLastIndex(reply);
    const sample = id < 0;
    const story = sample ? await prepareStory([{ mes: '晨雾慢慢漫过港口，旅客提着行李箱回头。' }], 0, settings)
        : await prepareStory(chat, id, settings);
    if (!story.lines.length) throw new Error('过滤后没有可分析的正文，不会发起请求');
    const { active, messages, profiles, viewpoint } = compilePrompt(settings, story);
    const box = modal('分镜请求预览', '<div class="sti-preview"><small></small></div>');
    const view = box.querySelector('.sti-preview');
    view.querySelector('small').textContent = (sample ? '示例剧情' : '第 ' + id + ' 楼') +
        ' · 生效 ' + active.length + ' 条 · 命中 ' + profiles.length + ' 个角色' +
        (viewpoint ? ' · 第一人称 · ' + viewpoint.name : '') + ' · 仅本地预览';
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '查看本轮生效的条目';
    details.append(summary, active.map(e => e.name).join('、') || '本轮没有生效的自定义条目');
    view.append(details);
    for (const { role, content } of messages) {
        const title = document.createElement('strong');
        title.textContent = roles[role] + ' · ' + role;
        const pre = document.createElement('pre');
        pre.textContent = content;
        view.append(title, pre);
    }
}

export function mountPresets(panel, settings, actions, log) {
    const root = panel.querySelector('.sti-presets');
    const $ = key => root.querySelector('[data-' + key + ']');
    const list = root.querySelector('.sti-rules');
    const tools = root.querySelector('.sti-tools');
    const pick = $('pick');
    const library = settings.presets;
    const current = () => library[settings.presetIndex];

    function changed(index) {
        actions.save();
        render();
        list.children[index]?.scrollIntoView({ block: 'nearest' });
    }
    function move(from, to) {
        if (from === to) return;
        const entries = current().entries;
        const [item] = entries.splice(from, 1);
        entries.splice(to, 0, item);
        changed(to);
    }
    function edit(index) {
        const entries = current().entries;
        editor(entries[index], (item, copy) => {
            if (copy) index++;
            entries.splice(index, copy ? 0 : 1, ...(item ? [item] : []));
            changed(index);
        });
    }
    function count() {
        const entries = current().entries;
        $('count').textContent = '已开启 ' + entries.filter(e => e.enabled).length + ' / ' + entries.length;
    }
    function toggle(item, name, change) {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = item;
        input.setAttribute('aria-label', '启用' + name);
        input.onchange = () => { change(input.checked); actions.save(); count(); };
        return input;
    }

    let dragging = null;
    function render() {
        const { entries, fixed: options } = current();
        pick.replaceChildren(...library.map((p, i) => new Option(p.name, String(i))));
        pick.selectedIndex = settings.presetIndex;
        $('remove').disabled = library.length < 2;
        count();
        list.replaceChildren();
        if (!entries.length) list.textContent = '添加一个条目来定制分镜规则';
        entries.forEach((item, i) => {
            const row = document.createElement('div');
            row.className = 'sti-rule';
            row.innerHTML = `<button class="sti-rule-open">
                <span class="sti-rule-title"><em></em><b></b></span><small></small></button>
                <div class="sti-move"><button aria-label="上移">↑</button><button aria-label="下移">↓</button></div>`;
            row.draggable = true;
            row.ondragstart = e => { dragging = i; e.dataTransfer.setData('text/plain', String(i)); };
            row.ondragend = () => { dragging = null; };
            row.ondragover = e => { if (dragging !== null) e.preventDefault(); };
            row.ondrop = e => {
                if (dragging === null) return;
                e.preventDefault();
                move(dragging, i);
                dragging = null;
            };
            const label = row.querySelector('em');
            label.textContent = roles[item.role] + (item.triggerMode === 'trigger' ? ' · 关键词' : '');
            label.dataset.role = item.role;
            row.querySelector('b').textContent = item.name;
            row.querySelector('small').textContent = item.content.trim().slice(0, 100);
            const [open, up, down] = row.querySelectorAll('button');
            open.onclick = () => edit(i);
            up.disabled = i === 0;
            down.disabled = i === entries.length - 1;
            up.onclick = () => move(i, i - 1);
            down.onclick = () => move(i, i + 1);
            row.append(toggle(item.enabled, item.name, value => { item.enabled = value; }));
            list.append(row);
        });
        const locks = root.querySelector('.sti-fixed');
        locks.replaceChildren();
        for (const [key, [name, hint]] of Object.entries(fixed)) {
            const row = document.createElement('label');
            row.className = 'sti-toggle';
            const description = document.createElement('span');
            description.textContent = name;
            const detail = document.createElement('small');
            detail.textContent = hint;
            description.append(detail);
            row.append(description, toggle(options[key] !== false, name, value => { options[key] = value; }));
            locks.append(row);
        }
    }

    function add(items) {
        for (const item of items) {
            item.name = uniqueName(library, item.name);
            library.push(item);
        }
        settings.presetIndex = library.length - items.length;
        tools.hidden = true;
        $('manage').setAttribute('aria-expanded', 'false');
        changed();
    }
    pick.onchange = () => { settings.presetIndex = pick.selectedIndex; changed(); };
    $('manage').onclick = () => {
        tools.hidden = !tools.hidden;
        $('manage').setAttribute('aria-expanded', String(!tools.hidden));
    };
    $('add').onclick = () => edit(current().entries.length);
    $('preview').onclick = () => showPreview(settings, actions.getContext()).catch(e => log(e.message, true));
    $('create').onclick = () => add([preset('新预设', [])]);
    $('copy').onclick = () => add([structuredClone(current())]);
    $('rename').onclick = () => {
        const name = window.prompt('预设名称', current().name)?.trim();
        if (!name || name === current().name) return;
        current().name = uniqueName(library, name);
        changed();
    };
    $('remove').onclick = () => {
        if (library.length < 2 || !confirm('删除整套预设「' + current().name + '」？')) return;
        library.splice(settings.presetIndex, 1);
        settings.presetIndex = Math.min(settings.presetIndex, library.length - 1);
        changed();
    };
    $('reset').onclick = () => {
        if (!confirm('用内置条目和默认开关覆盖当前预设？如需保留修改，请先复制。')) return;
        const next = builtinPreset();
        next.name = uniqueName(library.filter(p => p !== current()), next.name);
        library[settings.presetIndex] = next;
        changed();
    };
    $('export').onclick = () => {
        const link = document.createElement('a');
        const data = JSON.stringify(exportPreset(current()), null, 2);
        link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        link.download = current().name + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    const file = root.querySelector('input[type=file]');
    $('import').onclick = () => file.click();
    file.onchange = async () => {
        if (!file.files.length) return;
        try {
            const source = file.files[0];
            const items = importPresets(JSON.parse(await source.text()), source.name.replace(/\.json$/i, ''));
            upgradeSceneEntries(items);
            add(items);
            const note = '已新增 ' + items.length + ' 套分镜预设';
            log(note);
            toast(note, 'success');
        } catch (e) { log(e.message, true); }
        finally { file.value = ''; }
    };
    render();
}
