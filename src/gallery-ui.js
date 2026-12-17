import { chatImages, deleteImage, listImages } from './gallery.js';
import { showDialog, toast } from './toast.js';

const pageSize = 24;
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
const trash = icon('trash-can');

export function openGallery(getContext, log) {
    const panel = document.createElement('dialog');
    panel.className = 'sti-dialog sti-gallery';
    panel.setAttribute('aria-label', '插图库');
    panel.innerHTML = `<header><b>插图库</b><span data-count></span>
        <button data-refresh aria-label="刷新图库" title="刷新图库">${icon('rotate-right')}</button>
        <button data-close aria-label="关闭图库">×</button></header>
        <div class="sti-gallery-tools">
            <div><button data-all>全部图片</button><button data-chat>当前聊天</button></div>
            <small>最新在前</small>
        </div>
        <main>
            <div data-empty aria-live="polite"></div>
            <div class="sti-thumbs"></div>
        </main>
        <footer><button data-prev aria-label="上一页">${icon('chevron-left')}</button>
            <span data-page></span><button data-next aria-label="下一页">${icon('chevron-right')}</button></footer>`;
    document.body.append(panel);
    const $ = selector => panel.querySelector(selector);
    const grid = $('.sti-thumbs');
    let files = [], visible = [], references = new Map();
    let page = 0, current = false, busy = false, error = '';
    let viewer;

    function caption(path) {
        const ref = references.get(path);
        if (!ref) return path.split('/').pop().replace(/^([a-f0-9]{8})-[a-f0-9-]{27}\./i, '$1.');
        const swipe = ref.swipe == null ? '' : ' · 候选 ' + (ref.swipe + 1);
        return `第 ${ref.floor} 楼${swipe} · ${ref.title}`;
    }

    function showImage(button, path) {
        const img = new Image();
        img.alt = caption(path);
        img.loading = 'lazy';
        img.decoding = 'async';
        img.onerror = () => { button.textContent = '图片加载失败'; };
        img.src = path;
        button.replaceChildren(img);
    }

    function draw() {
        visible = current ? files.filter(path => references.has(path)) : files;
        const pages = Math.ceil(visible.length / pageSize);
        page = Math.min(page, Math.max(0, pages - 1));
        $('[data-all]').setAttribute('aria-pressed', String(!current));
        $('[data-chat]').setAttribute('aria-pressed', String(current));
        $('[data-count]').textContent = error ? '' : visible.length + ' 张';
        $('[data-empty]').textContent = error || (visible.length ? '' :
            current ? '当前聊天还没有插图' : '还没有插图，绘制完成后会显示在这里');
        $('footer').hidden = pages < 2;
        $('[data-page]').textContent = `${page + 1} / ${pages}`;
        $('[data-prev]').disabled = !page;
        $('[data-next]').disabled = page + 1 >= pages;
        grid.replaceChildren();
        for (const path of visible.slice(page * pageSize, (page + 1) * pageSize)) {
            const card = document.createElement('div');
            const label = caption(path);
            card.innerHTML = `<button class="sti-thumb"></button><div><span></span><button>${trash}</button></div>`;
            const [open, remove] = card.querySelectorAll('button');
            const name = card.querySelector('span');
            name.textContent = label;
            name.title = label;
            open.setAttribute('aria-label', '查看 ' + label);
            open.onclick = () => preview(visible.indexOf(path));
            showImage(open, path);
            remove.setAttribute('aria-label', '删除 ' + label);
            remove.title = '删除图片';
            remove.onclick = () => erase(path);
            grid.append(card);
        }
    }

    function move(next, filter = current) {
        page = next;
        current = filter;
        draw();
        $('main').scrollTop = 0;
    }

    function lock(value) {
        busy = value;
        for (const el of panel.querySelectorAll('main, .sti-gallery-tools, footer, [data-refresh]')) el.inert = value;
        if (viewer) viewer.inert = value;
    }

    async function refresh() {
        if (busy) return;
        lock(true);
        error = '正在读取图库…';
        files = [];
        draw();
        try {
            files = await listImages(getContext());
            references = chatImages(getContext().chat);
            error = '';
        } catch (e) {
            error = e.message + '，请点击右上角刷新重试';
        } finally {
            lock(false);
            move(0);
        }
    }

    async function erase(path) {
        if (busy || !confirm('永久删除这张图片文件？\n' + caption(path) +
            '\n\n分镜提示词会保留。其他聊天若引用了同一个文件，也将无法显示这张图。此操作无法撤销。')) return;
        lock(true);
        try {
            const { note, failed } = await deleteImage(getContext, path);
            files = files.filter(item => item !== path);
            viewer?.close();
            draw();
            log(note, failed);
            if (!failed) toast(note, 'success');
        } catch (e) {
            log(e.message, true);
        } finally {
            lock(false);
        }
    }

    function preview(index) {
        const box = viewer = document.createElement('dialog');
        box.className = 'sti-dialog sti-viewer';
        box.innerHTML = `<header><strong></strong><button aria-label="关闭大图">×</button></header>
            <a target="_blank" rel="noopener" title="打开原图"></a>
            <footer><button aria-label="上一张">${icon('chevron-left')}</button><span></span>
            <button aria-label="下一张">${icon('chevron-right')}</button><button>${trash} 删除</button></footer>`;
        const [close, prev, next, remove] = box.querySelectorAll('button');
        const link = box.querySelector('a');
        function display(i) {
            const path = visible[i];
            if (!path || busy) return;
            index = i;
            const seed = references.get(path)?.seed;
            box.querySelector('strong').textContent = caption(path) + (seed == null ? '' : ' · 种子 ' + seed);
            box.querySelector('span').textContent = `${index + 1} / ${visible.length}`;
            link.href = path;
            showImage(link, path);
            prev.disabled = index === 0;
            next.disabled = index === visible.length - 1;
        }
        prev.onclick = () => display(index - 1);
        next.onclick = () => display(index + 1);
        remove.onclick = () => erase(visible[index]);
        close.onclick = () => box.close();
        box.onkeydown = e => {
            if (e.key === 'ArrowLeft') prev.click();
            if (e.key === 'ArrowRight') next.click();
        };
        box.onclose = () => { box.remove(); viewer = null; };
        document.body.append(box);
        display(index);
        showDialog(box);
    }

    $('[data-all]').onclick = () => move(0, false);
    $('[data-chat]').onclick = () => move(0, true);
    $('[data-prev]').onclick = () => move(page - 1);
    $('[data-next]').onclick = () => move(page + 1);
    $('[data-refresh]').onclick = refresh;
    $('[data-close]').onclick = () => panel.close();
    panel.onclose = () => { viewer?.close(); panel.remove(); };
    showDialog(panel);
    refresh();
}
