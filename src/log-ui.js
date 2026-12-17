import { toast } from './toast.js';

export const logPanel = `
    <div class="sti-output">
        <div class="sti-row">
            <button data-output-toggle aria-expanded="true" aria-controls="sti-raw">
                <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>上次 LLM 原始输出
            </button>
            <button data-copy-output disabled><i class="fa-solid fa-copy" aria-hidden="true"></i> 复制</button>
        </div>
        <pre data-raw id="sti-raw" tabindex="0" aria-label="上次 LLM 原始输出"></pre>
    </div>
    <div class="sti-row sti-log-heading">
        <strong>最近活动 <small data-log-count>0</small></strong>
        <button data-clear-log disabled title="清空最近活动和上次 LLM 原始输出">
            <i class="fa-solid fa-trash-can" aria-hidden="true"></i> 清空日志
        </button>
    </div>
    <div data-log tabindex="0" aria-label="最近活动"></div>`;

export function mountLog(panel, onClear) {
    const raw = panel.querySelector('[data-raw]');
    const toggle = panel.querySelector('[data-output-toggle]');
    const copy = panel.querySelector('[data-copy-output]');
    const clear = panel.querySelector('[data-clear-log]');
    const count = panel.querySelector('[data-log-count]');
    const list = panel.querySelector('[data-log]');
    const clock = new Intl.DateTimeFormat('zh-CN', { timeStyle: 'medium', hour12: false });

    function update() {
        count.textContent = list.childElementCount;
        copy.disabled = !raw.textContent;
        clear.disabled = copy.disabled && !list.childElementCount;
    }
    function expand(open) {
        toggle.setAttribute('aria-expanded', String(open));
        raw.hidden = !open;
    }
    toggle.onclick = () => expand(raw.hidden);
    copy.onclick = async () => {
        const text = raw.textContent;
        try {
            await navigator.clipboard.writeText(text);
            toast('已复制原始输出', 'success');
        } catch {
            // The clipboard API is unavailable on many local HTTP installations.
            if (raw.textContent !== text) return;
            expand(true);
            window.getSelection()?.selectAllChildren(raw);
            toast('已选中原始输出，请手动复制');
        }
    };
    clear.onclick = () => {
        list.replaceChildren();
        raw.textContent = '';
        update();
        onClear();
        toast('日志已清空', 'success');
    };
    function append(text, failed) {
        const row = document.createElement('div');
        const time = document.createElement('time');
        const message = document.createElement('span');
        time.textContent = clock.format(new Date());
        message.textContent = text;
        if (failed) row.className = 'sti-log-error';
        row.append(time, message);
        list.prepend(row);
        if (list.childElementCount > 60) list.lastChild.remove();
        update();
    }
    function result(text) {
        raw.textContent = text;
        raw.scrollTop = 0;
        update();
    }
    return { append, result };
}
