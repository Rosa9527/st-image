import { storyContext } from './story.js';

self.onmessage = ({ data: { chat, depth, options } }) => {
    try {
        self.postMessage({ story: storyContext(chat, chat.length - 1, depth, options) });
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
