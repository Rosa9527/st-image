export const quotaPanel = `
    <div class="sti-quota">
        <div class="sti-row">
            <b>V5 剩余额度 <span data-percent>—</span></b>
            <button data-refresh>查询额度</button>
        </div>
        <progress max="100" value="0" hidden aria-label="V5 剩余额度"></progress>
        <small data-refill></small><small data-anlas></small>
    </div>`;

export function refillText({ seconds, percent, negative }) {
    if (negative) return '额度透支';
    if (percent === null) return '未返回 V5 用量';
    if (percent >= 100) return '已充满';
    if (!(seconds > 0)) return '暂无恢复时间';
    const mins = Math.ceil(seconds / 60);
    const time = seconds < 60 ? Math.ceil(seconds) + ' 秒' :
        mins < 60 ? mins + ' 分钟' : Math.floor(mins / 60) + ' 小时 ' + mins % 60 + ' 分钟';
    return '约 ' + time + '后恢复 1%';
}

export function mountQuota(panel, refresh) {
    const cards = panel.querySelectorAll('.sti-quota');
    for (const card of cards) card.querySelector('button').onclick = refresh;
    return data => {
        for (const card of cards) {
            const info = data && typeof data !== 'string' ? data : null;
            const percent = info?.percent;
            const bar = card.querySelector('progress');
            bar.hidden = percent == null;
            bar.value = Math.max(0, Math.min(100, percent ?? 0));
            card.querySelector('[data-percent]').textContent = percent == null ? '—' : percent + '%';
            card.querySelector('[data-refill]').textContent = info
                ? [info.tier, info.active === false ? '订阅未激活' : '', refillText(info), info.checked.toLocaleTimeString()].filter(Boolean).join(' · ')
                : data || '';
            card.querySelector('[data-anlas]').textContent = info?.anlas != null
                ? `Anlas ${info.anlas.toLocaleString()} · 套餐 ${info.fixed ?? '—'} · 充值 ${info.purchased ?? '—'}` : '';
        }
    };
}
