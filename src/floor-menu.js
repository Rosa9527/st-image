import { isStory, strip } from './story.js';

const controls = 'button, a, input, textarea, select, summary, [contenteditable=true], [role=button], .mes_buttons, .swipe_left, .swipe_right, video, audio';

export function mountFloorMenu(getContext, worker) {
    const chat = document.querySelector('#chat');
    const menu = document.createElement('div');
    menu.className = 'sti-floor-menu';
    menu.hidden = true;
    menu.innerHTML = `<small></small>
        <button type="button"><i class="fa-solid fa-wand-magic-sparkles"></i>图片生成</button>
        <button type="button"><i class="fa-solid fa-trash"></i>删除图片</button>`;
    const [draw, clear] = menu.querySelectorAll('button');
    document.body.append(menu);
    let lastTap;
    function close() {
        menu.hidden = true;
        lastTap = null;
        draw.onclick = clear.onclick = null;
    }
    function floor(target) {
        if (target.closest(controls)) return null;
        const row = target.closest('.mes[mesid]');
        return row?.querySelector('.edit_textarea') ? null : row;
    }
    function open(row, x, y) {
        close();
        if (!row) return;
        const id = Number(row.getAttribute('mesid'));
        const { chatId, chat, streamingProcessor } = getContext();
        const message = chat[id];
        if (!chatId || !isStory(message)) return;
        if (id === chat.length - 1 && streamingProcessor && !streamingProcessor.isFinished) return;
        const { swipe_id, mes } = message;
        const act = action => {
            close();
            const ctx = getContext();
            if (ctx.chatId !== chatId || ctx.chat[id] !== message || message.swipe_id !== swipe_id ||
                message.mes !== mes || !row.isConnected || row.querySelector('.edit_textarea')) return;
            action();
        };
        menu.querySelector('small').textContent = '第 ' + id + ' 楼';
        draw.onclick = () => act(() => worker.enqueue(id, { floor: true }));
        clear.disabled = strip(mes) === mes && !message.extra?.stImage;
        clear.onclick = () => act(() => worker.clearFloor(id));
        menu.hidden = false;
        const left = Math.max(6, Math.min(x + 8, innerWidth - menu.offsetWidth - 6));
        const top = y + menu.offsetHeight + 14 <= innerHeight ? y + 8 : Math.max(6, y - menu.offsetHeight - 8);
        Object.assign(menu.style, { left: left + 'px', top: top + 'px' });
        draw.focus({ preventScroll: true });
    }
    chat.addEventListener('dblclick', e => {
        if (e.button === 0) open(floor(e.target), e.clientX, e.clientY);
    });
    // Some touch browsers consume double taps for zoom and never send dblclick.
    chat.addEventListener('pointerup', e => {
        if (e.pointerType !== 'touch' || !e.isPrimary) return;
        const row = floor(e.target);
        const { clientX: x, clientY: y, timeStamp: time } = e;
        if (row && lastTap?.row === row && time - lastTap.time < 360 &&
            Math.hypot(x - lastTap.x, y - lastTap.y) < 28) {
            open(row, x, y);
            return;
        }
        lastTap = { row, x, y, time };
    });
    document.addEventListener('pointerdown', e => {
        if (!menu.hidden && !menu.contains(e.target)) close();
    }, true);
    document.addEventListener('keydown', e => { if (!menu.hidden && e.key === 'Escape') close(); });
    chat.addEventListener('scroll', close, { passive: true });
    window.addEventListener('resize', close);
    return close;
}
