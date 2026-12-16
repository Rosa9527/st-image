import { toast } from './toast.js';
import { dnaTags, exampleDNA, fanFields, originalFields, profileData, profileFields } from './profiles.js';

const labels = { identity: '身份与肤色', face: '脸型与五官', eyes: '眼睛与眉毛', nose: '鼻型与鼻梁', hair: '发色与发型' };
const dnaInputs = originalFields.map(key =>
    `<label>${labels[key]} · ${key}<textarea rows="2" data-${key} placeholder="${exampleDNA[key]}"></textarea></label>`
).join('');

export const profilePanel = `
    <div class="sti-profiles">
        <div data-list-view>
            <div class="sti-row">
                <strong data-total>角色档案</strong>
                <button class="sti-primary" data-new>＋ 新建角色</button>
            </div>
            <div class="sti-row">
                <small data-armed></small>
                <div class="sti-actions"><button data-enable-all>全开</button><button data-disable-all>全关</button></div>
            </div>
            <small>仅开启的角色会匹配过滤后的最新剧情。关闭后保留档案和已生成的分镜。</small>
            <div data-profiles></div>
        </div>
        <div data-form hidden>
            <div class="sti-row">
                <strong data-heading></strong>
                <button data-back>返回列表</button>
            </div>
            <label>名字<input data-name placeholder="例如 林雾"></label>
            <label>档案类型<select data-kind>
                <option value="original">原创角色 · 五项外貌</option>
                <option value="fan">同人角色 · 角色名标签</option>
            </select></label>
            <details data-source>
                <summary>从世界书提取 · AI 建档</summary>
                <div class="sti-source">
                    <small>只发送角色名字和你勾选的条目。提取后可修改，保存时只保留档案。</small>
                    <select data-world aria-label="选择世界书"></select>
                    <input data-search placeholder="搜索条目标题、关键词或内容" hidden>
                    <div data-entries></div>
                    <button data-draft disabled>提取角色 DNA</button>
                </div>
            </details>
            <span data-notice role="alert"></span>
            <label>触发关键词<input data-keys placeholder="名字、别名，用逗号分隔，留空使用名字"></label>
            <div data-original class="sti-dna">
                <small>角色 DNA · 每项建议 2–5 个英文标签，资料不足可留空。</small>
                ${dnaInputs}
                <label data-legacy hidden>旧版 DNA · 保留的标签会一同生效<textarea rows="3" data-extra></textarea></label>
            </div>
            <div data-fan class="sti-dna" hidden>
                <label>角色主标签 · 角色名 (作品名)<input data-tag placeholder="character name (work title)"></label>
                <label>简要外貌 · 可选，建议最多 3 个标签<input data-traits placeholder="silver hair, green eyes"></label>
            </div>
            <small>保留五官、发色、常态发型和辨识特征。临时服装、动作、情绪请放在剧情里。</small>
            <div class="sti-row">
                <button data-delete>删除</button>
                <button data-save class="sti-primary">保存档案</button>
            </div>
        </div>
    </div>`;

export function mountProfiles(panel, settings, actions, log) {
    const $ = key => panel.querySelector('[data-' + key + ']');
    const form = $('form');
    const world = $('world');
    let editing = null;
    let version = 0;
    let entries = [];
    let busy = false;
    const selected = new Set();

    function reportEnabled() {
        const count = settings.profiles.filter(p => p.enabled !== false).length;
        $('armed').textContent = '待触发 ' + count + ' / ' + settings.profiles.length;
        $('enable-all').disabled = count === settings.profiles.length;
        $('disable-all').disabled = count === 0;
    }

    function setAll(enabled) {
        for (const profile of settings.profiles) profile.enabled = enabled;
        actions.save();
        list();
    }
    $('enable-all').onclick = () => setAll(true);
    $('disable-all').onclick = () => setAll(false);

    function list() {
        reportEnabled();
        $('total').textContent = '角色档案 · ' + settings.profiles.length;
        const container = $('profiles');
        container.replaceChildren();
        if (!settings.profiles.length) {
            const empty = document.createElement('div');
            empty.className = 'sti-empty';
            empty.textContent = '新建第一个角色，手填 DNA 或从世界书提取';
            container.append(empty);
        }
        settings.profiles.forEach(profile => {
            const card = document.createElement('button');
            const name = document.createElement('b');
            const keys = document.createElement('small');
            const dna = document.createElement('span');
            name.textContent = profile.name + (profile.kind === 'fan' ? ' · 同人' : ' · 原创');
            keys.textContent = '触发 · ' + profile.keywords.join('、');
            dna.textContent = dnaTags(profile).join(', ');
            card.append(name, keys, dna);
            card.onclick = () => open(profile);
            const row = document.createElement('div');
            row.className = 'sti-character-row';
            const enabled = document.createElement('input');
            enabled.type = 'checkbox';
            enabled.checked = profile.enabled !== false;
            enabled.setAttribute('aria-label', '待触发 · ' + profile.name);
            enabled.onchange = () => {
                profile.enabled = enabled.checked;
                reportEnabled();
                actions.save();
            };
            row.append(card, enabled);
            container.append(row);
        });
    }

    function resetSources() {
        version++;
        entries = [];
        selected.clear();
        $('entries').replaceChildren();
        $('search').value = '';
        $('search').hidden = true;
        updateCount();
    }

    function showList() {
        resetSources();
        world.value = '';
        $('source').open = false;
        form.hidden = true;
        $('list-view').hidden = false;
        list();
    }

    const fields = kind => kind === 'fan' ? fanFields : [...originalFields, 'extra'];
    function showKind() {
        const fan = $('kind').value === 'fan';
        $('original').hidden = fan;
        $('fan').hidden = !fan;
        $('notice').textContent = '';
    }
    $('kind').onchange = showKind;

    function open(profile) {
        editing = profile;
        $('list-view').hidden = true;
        form.hidden = false;
        $('heading').textContent = profile ? '编辑角色' : '新建角色';
        $('name').value = profile?.name ?? '';
        $('keys').value = profile?.keywords.join(', ') ?? '';
        $('kind').value = profile?.kind ?? 'original';
        const dna = profile ? profileFields(profile) : {};
        for (const key of [...fields('original'), ...fanFields]) $(key).value = dna[key] ?? '';
        $('legacy').hidden = !dna.extra;
        showKind();
        $('delete').hidden = !profile;
        $('notice').textContent = '';
        $('name').focus();
    }

    $('new').onclick = () => open(null);
    $('back').onclick = showList;
    $('delete').onclick = () => {
        if (!confirm('删除角色档案「' + editing.name + '」？')) return;
        settings.profiles.splice(settings.profiles.indexOf(editing), 1);
        actions.save();
        showList();
        toast('已删除角色档案 · ' + editing.name, 'success');
    };
    $('save').onclick = () => {
        try {
            const kind = $('kind').value;
            const dna = Object.fromEntries(fields(kind).map(key => [key, $(key).value]));
            const data = profileData($('name').value, $('keys').value, dna, kind);
            if (settings.profiles.some(p => p !== editing && p.name === data.name)) throw new Error('已有同名角色，请选择其他名字');
            if (editing) Object.assign(editing, data);
            else settings.profiles.push({ ...data, enabled: true });
            actions.save();
            showList();
            const note = (editing ? '已更新角色档案 · ' : '已创建角色档案 · ') + data.name;
            log(note);
            toast(note, 'success');
        } catch (e) {
            $('notice').textContent = e.message;
            $('notice').scrollIntoView({ block: 'nearest' });
        }
    };

    // No book is read at startup or during normal scene planning.
    $('source').ontoggle = () => {
        if (!$('source').open || busy) return;
        const names = actions.getContext().getWorldInfoNames?.() ?? [];
        const old = world.value;
        world.replaceChildren(new Option(names.length ? '选择世界书' : '未找到世界书', ''));
        for (const name of names) world.add(new Option(name, name));
        if (names.includes(old)) world.value = old;
        else resetSources();
    };

    function updateCount() {
        $('draft').disabled = busy || !selected.size;
        $('draft').textContent = busy ? '等待 AI 建档…' : '提取角色 DNA · 已选 ' + selected.size + ' 条';
    }

    function showEntries() {
        const query = $('search').value.toLowerCase().trim();
        const container = $('entries');
        container.replaceChildren();
        for (const entry of entries) {
            if (!entry.search.includes(query)) continue;
            const label = document.createElement('label');
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.checked = selected.has(entry);
            check.onchange = () => {
                if (check.checked) selected.add(entry);
                else selected.delete(entry);
                updateCount();
            };
            const text = document.createElement('span');
            text.textContent = entry.title;
            const preview = document.createElement('small');
            preview.textContent = entry.content.slice(0, 95);
            text.append(preview);
            label.append(check, text);
            container.append(label);
        }
        if (!container.children.length) container.textContent = '没有匹配的非空条目';
    }

    world.onchange = async () => {
        resetSources();
        if (!world.value) return;
        const ticket = version;
        $('entries').textContent = '正在读取…';
        try {
            const book = await actions.getContext().loadWorldInfo(world.value);
            if (version !== ticket) return;
            if (!book?.entries) throw new Error('读取失败，请重新选择世界书');
            entries = Object.values(book.entries).filter(e => e?.content?.trim()).map(e => {
                const keys = e.key?.join?.('、') || '';
                const title = e.comment || keys || '条目 ' + e.uid;
                return { title, content: e.content, search: [title, keys, e.content].join(' ').toLowerCase() };
            });
            $('search').hidden = false;
            showEntries();
        } catch (e) {
            if (version === ticket) $('entries').textContent = e.message;
        }
    };
    $('search').oninput = showEntries;

    function setBusy(value) {
        busy = value;
        for (const input of form.querySelectorAll('input, textarea, select, button')) input.disabled = busy;
        updateCount();
    }
    $('draft').onclick = () => {
        if (!$('name').value.trim()) {
            $('name').focus();
            $('notice').textContent = '请先填写角色名字';
            return;
        }
        const source = [...selected].map(({ title, content }) => ({ title, content }));
        setBusy(true);
        $('notice').textContent = '已加入串行队列，可在任务页停止';
        const kind = $('kind').value;
        const accepted = actions.draft($('name').value, source, kind, (data, error) => {
            setBusy(false);
            if (!data) {
                $('notice').textContent = error;
                return;
            }
            $('keys').value = data.keywords.join(', ');
            for (const [key, value] of Object.entries(data.dna)) $(key).value = value;
            $('source').open = false;
            $('notice').textContent = '已提取草稿，请检查关键词与 DNA 后保存';
            toast('角色 DNA 草稿已生成，请检查后保存', 'success');
        });
        if (!accepted) {
            setBusy(false);
            $('notice').textContent = '已有建档任务，请稍后再试';
        }
    };
    list();
}
