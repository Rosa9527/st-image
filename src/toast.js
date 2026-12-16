// Modal dialogs sit above the document regardless of z-index. Keep the toast
// container in the active plugin dialog and move it back when that dialog closes.
let host;
function place() {
    if (!host) return;
    const dialogs = document.querySelectorAll('dialog.sti-dialog[open]');
    const target = dialogs[dialogs.length - 1] || document.body;
    if (host.parentNode !== target) target.append(host);
}

export function showDialog(dialog) {
    dialog.showModal();
    place();
    dialog.addEventListener('close', place, { once: true });
}

const icons = { progress: 'spinner fa-spin', success: 'circle-check', info: 'circle-info', error: 'circle-exclamation' };

export function clearProgress() {
    host?.querySelector('[data-kind="progress"]')?.remove();
}

// Keep the latest result visible while the next request starts.
export function toast(text, kind = 'info') {
    if (!host) {
        host = document.createElement('div');
        host.className = 'sti-toasts';
        host.setAttribute('aria-live', 'polite');
    }
    place();
    clearProgress();
    if (kind !== 'progress') host.replaceChildren();

    const row = document.createElement('div');
    row.dataset.kind = kind;
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-' + icons[kind];
    icon.setAttribute('aria-hidden', 'true');
    const message = document.createElement('span');
    message.textContent = text;
    row.append(icon, message);
    host.append(row);
    setTimeout(() => row.remove(), kind === 'error' ? 6000 : 3200);
}
