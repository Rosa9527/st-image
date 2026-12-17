export const taskPanel = `
    <div class="sti-manual">
        <button data-act="manual" class="sti-primary"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> 分析最新剧情 / 续画</button>
        <small>手动分析不受自动分析开关和字数限制。已有分镜时只补画缺图。</small>
    </div>
    <div class="sti-row sti-task-heading">
        <strong>串行队列 <small data-task-count>0</small></strong>
        <button data-act="cancel" disabled><i class="fa-solid fa-stop" aria-hidden="true"></i> 全部停止</button>
    </div>
    <div class="sti-row sti-task-notice" hidden>
        <span></span>
        <button data-act="resume" class="sti-primary" hidden>恢复队列</button>
    </div>
    <ol data-tasks aria-label="任务队列"></ol>
    <div data-task-empty class="sti-empty">暂无任务</div>
    <small data-task-help hidden>点 × 取消单项。已发送的请求结束后，才会开始下一项。</small>`;

function createRow(job, stop) {
    const row = document.createElement('li');
    row.innerHTML = `<span><i aria-hidden="true"></i></span>
        <div><b></b><small></small></div>
        <button type="button" data-stop-task><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
    row.querySelector('b').textContent = job.name;
    row.querySelector('button').onclick = () => stop(job);
    return row;
}

export function mountTasks(panel, actions, announce) {
    const list = panel.querySelector('[data-tasks]');
    const count = panel.querySelector('[data-task-count]');
    const empty = panel.querySelector('[data-task-empty]');
    const help = panel.querySelector('[data-task-help]');
    const cancel = panel.querySelector('[data-act=cancel]');
    const resume = panel.querySelector('[data-act=resume]');
    const notice = panel.querySelector('.sti-task-notice');
    const rows = new Map();
    let running;
    cancel.onclick = () => {
        announce('已停止全部任务');
        actions.cancel(true);
    };
    resume.onclick = actions.resume;
    function stop(job) {
        if (!rows.has(job)) return;
        announce((running === job ? '已停止 · ' : '已取消排队 · ') + job.name);
        actions.cancelOne(job);
    }

    return ({ active, pending, paused }) => {
        running = active?.stopped ? null : active;
        const jobs = new Set(running ? [running, ...pending] : pending);
        count.textContent = jobs.size;
        cancel.disabled = !jobs.size;
        empty.hidden = Boolean(jobs.size || active?.stopped || paused);
        help.hidden = !jobs.size || active?.stopped || paused;
        notice.hidden = !paused && !active?.stopped;
        resume.hidden = !paused;
        notice.querySelector('span').textContent = paused
            ? '队列已暂停，请确认服务端已停止生成后再恢复。'
            : '已停止，等待已发送的请求结束。';

        // Tasks only enter at the end. Preserve existing buttons as progress changes.
        for (const [job, row] of rows) {
            if (jobs.has(job)) continue;
            row.remove();
            rows.delete(job);
        }
        for (const job of jobs) {
            if (!rows.has(job)) {
                const row = createRow(job, stop);
                rows.set(job, row);
                list.append(row);
            }
            const row = rows.get(job);
            const current = running === job;
            row.classList.toggle('sti-running', current);
            row.querySelector('i').className = current ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-clock';
            row.querySelector('small').textContent = current
                ? [job.status, job.progress === '…' ? '' : job.progress].filter(Boolean).join(' · ')
                : '排队等待';
            const button = row.querySelector('button');
            button.title = current ? '停止任务' : '取消排队';
            button.setAttribute('aria-label', button.title + ' · ' + job.name);
        }
    };
}
