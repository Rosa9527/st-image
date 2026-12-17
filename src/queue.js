// Keep the lock until the entire turn (including local saves) settles. Stopping a
// running request discards its result but waits for the provider to finish.
export function createQueue(report, locks = globalThis.navigator?.locks) {
    const pending = [];
    let active = null;
    let paused = false;
    const update = waiting => report({ active, pending, paused, waiting });
    function cancelMatching(matches) {
        for (let i = pending.length - 1; i >= 0; i--) {
            if (matches(pending[i])) pending.splice(i, 1)[0].cancel?.();
        }
        if (active && !active.stopped && matches(active)) {
            active.stopped = true;
            active.waitController.abort();
            active.cancel?.();
            active.progress = '';
            active.status = '已停止，等待当前请求返回';
        }
        update();
    }
    async function drain() {
        if (active || paused || !pending.length) return;
        const job = active = pending.shift();
        job.waitController = new AbortController();
        update();
        const execute = async () => {
            if (job.stopped) return;
            await job.run(job, (status, progress = '') => {
                if (job.stopped) return;
                Object.assign(job, { status, progress });
                update();
            });
        };
        try {
            if (locks) await locks.request('st-image:turn', { signal: job.waitController.signal }, execute);
            else await execute();
        } catch (error) {
            // A timeout leaves the server state unknown, even after a stop.
            if (job.stopped && error.name !== 'TimeoutError') return;
            paused = true;
            job.error(error);
        } finally {
            active = null;
            update();
            void drain();
        }
    }
    return {
        add(job) {
            if ([active, ...pending].some(item => item && !item.stopped && item.key === job.key)) return false;
            pending.push({ ...job, status: '等待执行', stopped: false });
            update(active || paused ? job : null);
            void drain();
            return true;
        },
        cancelMatching,
        cancelOne(target) { cancelMatching(job => job === target); },
        cancel(all = false) { cancelMatching(job => all || job === active); },
        resume() {
            paused = false;
            update();
            void drain();
        },
    };
}
