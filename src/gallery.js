import { readShots } from './story.js';

const folder = 'st-image';
const directory = '/user/images/' + folder + '/';

// Both the server list and imported chat metadata are untrusted.
export function imagePath(value) {
    if (typeof value !== 'string' || !/^\/?user\/images\/st-image\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(value)) return null;
    return directory + value.split('/').pop();
}

async function request(ctx, action, body) {
    const response = await fetch('/api/images/' + action, {
        method: 'POST', headers: ctx.getRequestHeaders(), body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error((action === 'list' ? '读取图库失败' : '删除图片失败') + ' · HTTP ' + response.status);
    return response;
}

export async function listImages(ctx) {
    const response = await request(ctx, 'list', { folder, sortField: 'date', sortOrder: 'desc' });
    const files = await response.json();
    if (!Array.isArray(files)) throw new Error('酒馆返回的图片列表格式有误');
    return [...new Set(files.map(name => typeof name === 'string' && imagePath(directory + name)).filter(Boolean))];
}

export function chatImages(chat) {
    const index = new Map();
    function collect(extra, text, floor, swipe) {
        if (!extra?.stImage) return;
        let shots = [];
        try { shots = readShots(text || ''); } catch { /* The file is still accessible without a title. */ }
        for (const [id, picture] of Object.entries(extra.stImage)) {
            const path = imagePath(picture?.path);
            if (!path || index.has(path)) continue;
            const title = shots.find(shot => shot.id === id)?.title || '剧情插图';
            index.set(path, { floor, swipe, title, seed: picture.seed });
        }
    }
    chat.forEach((message, floor) => {
        collect(message.extra, message.mes, floor);
        message.swipe_info?.forEach((info, swipe) => {
            collect(info?.extra, message.swipes?.[swipe], floor, swipe);
        });
    });
    return index;
}

// A swipe may share its extra object with the visible reply. Never mutate it in place.
function unlink(item, path) {
    const pictures = item?.extra?.stImage;
    if (!pictures) return false;
    const remaining = Object.entries(pictures).filter(([, saved]) => imagePath(saved?.path) !== path);
    if (remaining.length === Object.keys(pictures).length) return false;
    item.extra = { ...item.extra };
    if (remaining.length) item.extra.stImage = Object.fromEntries(remaining);
    else delete item.extra.stImage;
    return true;
}

export async function deleteImage(getContext, value) {
    const path = imagePath(value);
    if (!path) throw new Error('图片路径无效');
    const before = getContext();
    const { chatId, chat } = before;
    await request(before, 'delete', { path });
    // Only touch the original chat and paths that still point to the deleted file.
    const ctx = getContext();
    if (!chatId || chatId !== ctx.chatId || chat !== ctx.chat) return { note: '图片已删除' };
    const redraw = [];
    let changed = false;
    chat.forEach((message, id) => {
        if (unlink(message, path)) {
            redraw.push(id);
            changed = true;
        }
        message.swipe_info?.forEach(info => {
            if (unlink(info, path)) changed = true;
        });
    });
    if (!changed) return { note: '图片已删除' };
    try {
        await ctx.saveChat();
        const now = getContext();
        if (chatId === now.chatId && chat === now.chat) {
            for (const id of redraw) now.updateMessageBlock(id, chat[id]);
        }
        return { note: '图片已删除，分镜已保留' };
    } catch {
        return { note: '文件已删除，但聊天更新失败，请检查当前聊天', failed: true };
    }
}
