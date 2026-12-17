import { compileRule } from './filters.js';
import { prepareStory, reply } from './story.js';

const scopes = { all: '全部剧情', plot: '本楼正文', context: '前文与玩家输入' };

export const filterPanel = `
    <div class="sti-filters">
        <div data-library>
            <div class="sti-row">
                <strong>剧情过滤</strong>
                <button class="sti-primary" data-add>＋ 添加正则</button>
            </div>
            <small>自动移除 &lt;bbs_end&gt;…&lt;/bbs_end&gt; 整块内容。分镜分析、角色匹配和预设关键词触发使用过滤结果，聊天原文不变。</small>
            <label class="sti-toggle sti-planning">
                <span>屏蔽 &lt;planning&gt;…&lt;/planning&gt;<small>内置 · 全部剧情 · 最先执行</small></span>
                <input type="checkbox" data-planning>
            </label>
            <div class="sti-rules"></div>
        </div>
        <div data-rule-editor hidden>
            <div class="sti-row"><strong data-caption></strong><button data-back>返回列表</button></div>
            <label>规则名称<input data-title placeholder="例如 移除旁注"></label>
            <label>正则表达式<textarea rows="2" data-pattern spellcheck="false" placeholder="&lt;note&gt;[\\s\\S]*?&lt;/note&gt;"></textarea></label>
            <div class="sti-grid">
                <label>标志<input data-flags spellcheck="false" placeholder="gi"></label>
                <label>应用范围<select data-scope>
                    <option value="all">全部剧情</option>
                    <option value="plot">本楼正文</option>
                    <option value="context">前文与玩家输入</option>
                </select></label>
            </div>
            <small>g 全部匹配，i 忽略大小写，m 多行，s 允许点号匹配换行，u Unicode。也可以直接填写 /表达式/gi。</small>
            <label>替换为<textarea rows="2" data-replacement placeholder="留空即删除，可用 $1、$2 引用捕获组"></textarea></label>
            <small data-error role="alert"></small>
            <div class="sti-row"><button data-delete>删除规则</button><button class="sti-primary" data-save>保存规则</button></div>
        </div>
        <div class="sti-test">
            <div class="sti-row"><strong>本地测试</strong><button data-load>填入最新回复</button></div>
            <small data-tip></small>
            <textarea data-sample rows="3" placeholder="粘贴一段剧情"></textarea>
            <button data-test>查看过滤结果</button>
            <pre data-result hidden></pre>
        </div>
    </div>`;

export function mountFilters(panel, settings, actions) {
    const root = panel.querySelector('.sti-filters');
    const $ = key => root.querySelector('[data-' + key + ']');
    const rules = settings.regexRules;
    const list = root.querySelector('.sti-rules');
    let editing = null;
    let revision = 0;
    function invalidate() {
        revision++;
        $('result').hidden = true;
        $('error').textContent = '';
    }
    root.addEventListener('input', invalidate);
    $('planning').checked = settings.hidePlanning;
    $('planning').onchange = () => {
        settings.hidePlanning = $('planning').checked;
        actions.save();
    };
    function edit(index) {
        invalidate();
        editing = index;
        const rule = rules[index];
        $('library').hidden = true;
        $('rule-editor').hidden = false;
        $('caption').textContent = rule ? '编辑正则' : '添加正则';
        $('delete').hidden = !rule;
        $('title').value = rule?.name ?? '';
        $('pattern').value = rule?.pattern ?? '';
        $('flags').value = rule?.flags ?? 'gi';
        $('scope').value = rule?.scope ?? 'all';
        $('replacement').value = rule?.replacement ?? '';
        $('tip').textContent = '单独测试本条规则，包含尚未保存的修改。';
        $('title').focus();
    }
    function draft() {
        const rule = {
            name: $('title').value.trim(), pattern: $('pattern').value,
            flags: $('flags').value.trim(), scope: $('scope').value,
            replacement: $('replacement').value, enabled: rules[editing]?.enabled ?? true,
        };
        const regex = compileRule(rule);
        rule.pattern = regex.source;
        rule.flags = regex.flags;
        return rule;
    }
    function move(from, to) {
        rules.splice(to, 0, rules.splice(from, 1)[0]);
        actions.save();
        render();
        list.children[to].scrollIntoView({ block: 'nearest' });
    }
    function render() {
        invalidate();
        editing = null;
        $('library').hidden = false;
        $('rule-editor').hidden = true;
        $('tip').textContent = '按本楼正文测试已开启的规则，包含插件的基础清理。不会调用 API。';
        list.replaceChildren();
        rules.forEach((rule, i) => {
            const row = document.createElement('div');
            row.className = 'sti-rule';
            row.innerHTML = `<button class="sti-rule-open"><span class="sti-rule-title"><em></em><b></b></span><small></small></button>
                <div class="sti-move"><button aria-label="上移">↑</button><button aria-label="下移">↓</button></div>
                <input type="checkbox">`;
            row.querySelector('em').textContent = scopes[rule.scope];
            row.querySelector('b').textContent = rule.name;
            row.querySelector('small').textContent = `/${rule.pattern}/${rule.flags} → ${rule.replacement || '删除'}`;
            const [open, up, down] = row.querySelectorAll('button');
            open.onclick = () => edit(i);
            up.disabled = i === 0;
            down.disabled = i === rules.length - 1;
            up.onclick = () => move(i, i - 1);
            down.onclick = () => move(i, i + 1);
            const toggle = row.querySelector('input');
            toggle.setAttribute('aria-label', '启用' + rule.name);
            toggle.checked = rule.enabled;
            toggle.onchange = () => { rule.enabled = toggle.checked; actions.save(); };
            list.append(row);
        });
    }
    $('add').onclick = () => edit(rules.length);
    $('back').onclick = render;
    $('save').onclick = () => {
        try {
            const rule = draft();
            if (!rule.name) throw new Error('请填写规则名称');
            rules[editing] = rule;
            actions.save();
            render();
        } catch (e) { $('error').textContent = e.message; }
    };
    $('delete').onclick = () => {
        if (!confirm('删除规则「' + rules[editing].name + '」？')) return;
        rules.splice(editing, 1);
        actions.save();
        render();
    };
    $('load').onclick = () => {
        invalidate();
        $('sample').value = actions.getContext().chat.findLast(reply)?.mes ?? '';
        $('sample').focus();
    };
    $('test').onclick = async () => {
        const ticket = ++revision;
        const output = $('result');
        output.hidden = false;
        output.textContent = '正在过滤…';
        try {
            const config = editing === null ? settings :
                { hidePlanning: false, regexRules: [{ ...draft(), scope: 'all', enabled: true }] };
            const { lines } = await prepareStory([{ mes: $('sample').value }], 0, config);
            if (ticket === revision) output.textContent = lines.map(line => line.text).join('\n') || '（没有剩余正文）';
        } catch (e) {
            if (ticket === revision) output.textContent = e.message;
        }
    };
    render();
}
