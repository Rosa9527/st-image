import { saveBase64AsFile } from '../../../utils.js';
import { createIllustrator } from './src/illustrator.js';
import { hidePrompts, reply } from './src/story.js';
import { initSettings, mountSettings } from './src/settings.js';
import { mountFloorMenu } from './src/floor-menu.js';
import { mountRenderer } from './src/renderer.js';

const getContext = () => SillyTavern.getContext();
const { extensionSettings, eventSource, eventTypes, saveSettingsDebounced } = getContext();
const settings = initSettings(extensionSettings);
globalThis.stImageHidePrompts = hidePrompts;

const ui = mountSettings(settings, {
    save: saveSettingsDebounced,
    manual: () => worker.enqueue(getContext().chat.findLastIndex(reply)),
    cancel: all => worker.cancel(all),
    cancelOne: job => worker.cancelOne(job),
    resume: () => worker.resume(),
    test: () => worker.test(),
    models: done => worker.models(done),
    quota: () => worker.quota(),
    draft: (...args) => worker.draft(...args),
    getContext,
});
const render = mountRenderer(getContext, ui, (id, edit) => worker.enqueue(id, { edit }));
const worker = createIllustrator({
    getContext, settings, ui, render,
    upload: ({ base64, format }) => saveBase64AsFile(base64, 'st-image', getContext().uuidv4(), format),
});

const closeMenu = mountFloorMenu(getContext, worker);

eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, (id, type) => {
    if (['first_message', 'impersonate', 'extension', 'command'].includes(type)) return;
    worker.enqueue(Number(id), { auto: true });
});
eventSource.on(eventTypes.CHAT_CHANGED, () => { closeMenu(); worker.cancel(true); });
