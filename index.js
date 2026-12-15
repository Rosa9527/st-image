import { saveBase64AsFile } from '../../../utils.js';
import { createIllustrator } from './src/illustrator.js';
import { generateImage } from './src/providers.js';
import { isReply } from './src/prompt.js';
import { initSettings, mountSettings } from './src/settings.js';

const getContext = () => SillyTavern.getContext();
const { extensionSettings, eventSource, eventTypes, saveSettingsDebounced } = getContext();
const settings = initSettings(extensionSettings);

const report = mountSettings(settings, {
    save: saveSettingsDebounced,
    cancel: () => illustrator.cancel(),
    manual: () => {
        const id = getContext().chat.findLastIndex(isReply);
        void illustrator.enqueue(id, true);
    },
});

const illustrator = createIllustrator({
    getContext, settings, report,
    generate: generateImage,
    upload: ({ base64, format }) => saveBase64AsFile(base64, 'st-image', getContext().uuidv4(), format),
});

eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, (id, type) => {
    if (['first_message', 'impersonate', 'extension', 'command'].includes(type)) return;
    // Never block SillyTavern's own reply finalization on an image request.
    void illustrator.enqueue(Number(id));
});
eventSource.on(eventTypes.CHAT_CHANGED, illustrator.cancel);
