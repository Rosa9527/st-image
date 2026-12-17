import { deletePlan, llmDefaults, planNames, savePlan, switchPlan } from './llm-plans.js';
import { toast } from './toast.js';

export const plansPanel = `
    <div class="sti-plans">
        <div class="sti-row"><strong>API 方案</strong><small>修改自动保存</small></div>
        <div data-llm-library>
            <select data-llm-plan aria-label="切换 API 方案"></select>
            <div class="sti-plan-actions">
                <button data-llm-new>＋ 新建</button>
                <button data-llm-copy>另存为</button>
                <button data-llm-rename>改名</button>
                <button data-llm-remove title="删除当前方案" aria-label="删除当前方案"><i class="fa-solid fa-trash-can"></i></button>
            </div>
        </div>
        <div data-llm-editor hidden>
            <input data-llm-title aria-label="方案名称" placeholder="方案名称" autocomplete="off" maxlength="60">
            <button data-llm-cancel>取消</button>
            <button data-llm-save class="sti-primary">保存</button>
        </div>
    </div>`;

export const thinkingField = `
    <div class="sti-thinking">
        <label>思考等级 · DeepSeek
            <select name="thinking">
                <option value="default">跟随接口</option>
                <option value="disabled">关闭思考</option>
                <option value="low">低 · Low</option>
                <option value="high">高 · High</option>
                <option value="max">最高 · Max</option>
            </select>
        </label>
        <small data-llm-thinking-help></small>
    </div>`;

export function mountPlans(panel, settings, actions, clearModels) {
    const root = panel.querySelector('.sti-plans');
    const $ = key => root.querySelector('[data-llm-' + key + ']');
    const thinking = panel.querySelector('[name=thinking]');
    const title = $('title');
    const select = $('plan');
    let action;

    function hint() {
        const enabled = ['low', 'high', 'max'].includes(thinking.value);
        panel.querySelector('[name=temperature]').disabled = enabled;
        panel.querySelector('[data-llm-thinking-help]').textContent = enabled
            ? 'DeepSeek 思考模式下不发送温度参数。'
            : thinking.value === 'disabled' ? '明确要求接口关闭思考。' : '不发送思考参数，适合其他兼容接口。';
    }
    function render() {
        select.replaceChildren(...planNames(settings).map(name => new Option(name, name)));
        select.value = settings.llmPlanName;
        $('remove').disabled = !settings.otherLlmPlans.length;
        $('library').hidden = false;
        $('editor').hidden = true;
        for (const key of Object.keys(llmDefaults)) {
            const field = panel.querySelector('[name=' + key + ']');
            if (field.type === 'checkbox') field.checked = settings[key];
            else field.value = settings[key];
        }
        hint();
    }
    function commit(message) {
        clearModels();
        render();
        actions.save();
        toast(message + ' · ' + settings.llmPlanName, 'success');
    }
    select.onchange = () => {
        switchPlan(settings, select.value);
        commit('已切换');
    };
    thinking.addEventListener('input', hint);
    for (const key of ['new', 'copy', 'rename']) {
        $(key).onclick = () => {
            action = key;
            $('library').hidden = true;
            $('editor').hidden = false;
            $('save').textContent = key === 'new' ? '新建' : '保存';
            title.value = key === 'new' ? '' : settings.llmPlanName + (key === 'copy' ? ' 副本' : '');
            title.focus();
            title.select();
        };
    }
    $('cancel').onclick = () => { render(); select.focus(); };
    $('save').onclick = () => {
        try {
            savePlan(settings, action, title.value);
            commit(action === 'new' ? '已新建' : '已保存');
        } catch (e) {
            toast(e.message, 'error');
            title.focus();
        }
    };
    title.onkeydown = e => {
        if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return;
        e.preventDefault();
        $(e.key === 'Enter' ? 'save' : 'cancel').click();
    };
    $('remove').onclick = () => {
        if (!confirm('删除 API 方案「' + settings.llmPlanName + '」及其连接配置？')) return;
        deletePlan(settings);
        commit('已删除并切换至');
    };
    render();
}
