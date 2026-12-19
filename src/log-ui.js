import { toast } from './toast.js';
import { novelCaptions } from './captions.js';

export function formatShotLog(config, shots) {
    return shots.map((shot, i) => {
        const { input, negative, characters } = novelCaptions(config, shot);
        const lines = [`第 ${i + 1} 镜 · P${shot.index + 1} · ${shot.title || '剧情插图'}`, '场景  ' + input];
        characters.forEach(({ prompt, uc }, n) => {
            lines.push(`角色 ${n + 1}  ${prompt}`);
            if (uc) lines.push(`角色 ${n + 1} 负面  ${uc}`);
        });
        if (negative) lines.push('全局负面  ' + negative);
        return lines.join('\n');
    }).join('\n\n');
}

export const logPanel = `
    <div class="sti-output">
        <div class="sti-row">
            <button data-output-toggle aria-expanded="true" aria-controls="sti-raw">
                <i class="fa-solid fa-chevron-down" aria-hidden="true"></i><span>上次 LLM 原始输出</span>
            </button>
            <button data-output-view hidden aria-controls="sti-raw">绘图词</button>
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
    const view = panel.querySelector('[data-output-view]');
    let original = '', compiled = '', showingShots = false;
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
    function display(showShots) {
        showingShots = showShots;
        const title = showShots ? '上次分镜绘图词' : '上次 LLM 原始输出';
        toggle.querySelector('span').textContent = title;
        raw.setAttribute('aria-label', title);
        view.textContent = showShots ? '原始输出' : '绘图词';
        view.hidden = !compiled;
        raw.textContent = showShots ? compiled : original;
        raw.scrollTop = 0;
        update();
    }
    view.onclick = () => {
        display(!showingShots);
        expand(true);
    };
    copy.onclick = async () => {
        const text = raw.textContent;
        try {
            await navigator.clipboard.writeText(text);
            toast('已复制' + (showingShots ? '绘图词' : '原始输出'), 'success');
        } catch {
            // The clipboard API is unavailable on many local HTTP installations.
            if (raw.textContent !== text) return;
            expand(true);
            window.getSelection()?.selectAllChildren(raw);
            toast('已选中内容，请手动复制');
        }
    };
    clear.onclick = () => {
        list.replaceChildren();
        result('');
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
        original = text;
        compiled = '';
        display(false);
    }
    function captions(config, shots) {
        compiled = formatShotLog(config, shots);
        view.hidden = !compiled;
    }
    return { append, result, captions };
}
