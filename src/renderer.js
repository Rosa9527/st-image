import { preview, readShots } from './story.js';
import { imagePath } from './gallery.js';

export function mountRenderer(getContext, ui, redraw) {
    const formatter = getContext().messageFormatter;
    // The Markdown stage only sees a short opaque code span, never the LLM output.
    formatter?.addHook(preview, { stage: formatter.stage.BEFORE_REGEX });

    function mount(root) {
        const cache = new Map();
        for (const code of root.querySelectorAll('.mes_text code')) {
            const token = code.textContent.match(/^STIMG:([a-f0-9-]{36})(?: |$)/i);
            if (!token) continue;
            const id = Number(code.closest('.mes')?.getAttribute('mesid'));
            const message = getContext().chat[id];
            if (!message) continue;
            let shot;
            try {
                if (!cache.has(message)) cache.set(message, readShots(message.mes));
                shot = cache.get(message).find(s => s.id === token[1]);
            }
            catch { code.textContent = '插图标记损坏'; continue; }
            if (!shot) continue;
            const saved = message.extra?.stImage?.[shot.id];
            const frame = document.createElement('span');
            frame.className = 'sti-frame';
            const title = document.createElement('span');
            title.textContent = shot.title || '剧情插图';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.textContent = saved ? '编辑 / 重绘' : '查看提示词 / 绘制';
            const source = message.mes;
            edit.onclick = () => ui.edit(shot, saved, next => {
                if (getContext().chat[id] !== message || message.mes !== source) return ui.log('原回复已改变，请重新打开', true);
                redraw(id, next);
            });
            const path = imagePath(saved?.path);
            if (path) {
                const link = document.createElement('a');
                link.href = path;
                link.target = '_blank';
                link.rel = 'noopener';
                const img = new Image();
                img.onerror = () => {
                    link.remove();
                    edit.textContent = '图片不可用 · 重绘';
                };
                img.src = path;
                img.alt = title.textContent;
                img.loading = 'lazy';
                link.append(img);
                frame.append(link);
            }
            frame.append(title, edit);
            code.replaceWith(frame);
        }
    }
    const chat = document.querySelector('#chat');
    const observer = new MutationObserver(records => {
        const roots = new Set();
        for (const record of records) {
            if (!record.addedNodes.length) continue;
            const msg = record.target.closest?.('.mes');
            if (msg) roots.add(msg);
            else for (const el of record.addedNodes) {
                if (el.nodeType === 1 && (el.matches('.mes') || el.querySelector('.mes'))) roots.add(el);
            }
        }
        for (const root of roots) mount(root);
    });
    observer.observe(chat, { subtree: true, childList: true });
    mount(chat);
    return id => {
        const root = chat.querySelector(`.mes[mesid="${id}"]`);
        if (root) mount(root);
    };
}
