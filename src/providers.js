import { sceneCaption } from './captions.js';

function endpoint(address, path) {
    let url;
    try {
        url = new URL(address.trim());
        if (!['https:', 'http:'].includes(url.protocol)) throw new Error();
    } catch {
        throw new Error('请填写完整的 HTTP 或 HTTPS 接口地址');
    }
    const base = url.pathname.replace(/\/+$/, '');
    url.pathname = base.endsWith(path) ? base : (base || (path.startsWith('/chat') ? '/v1' : '')) + path;
    return url;
}

function bearer(token) {
    return token.trim() ? { Authorization: 'Bearer ' + token.trim().replace(/^Bearer\s+/i, '') } : {};
}

async function request(url, body, headers, signal) {
    const response = await fetch(url, {
        method: 'POST', body: JSON.stringify(body), signal,
        headers: { 'Content-Type': 'application/json', ...headers },
    });
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        const reason = data?.error?.message || data?.message || data?.error;
        const detail = typeof reason === 'string' ? reason.slice(0, 180) : '请核对接口、额度和模型设置';
        throw new Error(`HTTP ${response.status} · ${detail}`);
    }
    return response;
}

function llmEndpoint(config) {
    const url = endpoint(config.llmUrl, '/chat/completions');
    const auth = bearer(config.llmKey);
    if (!config.proxy) return { url, auth };
    if (!auth.Authorization) throw new Error('使用酒馆转发时请填写独立的 LLM 密钥');
    if (url.search) throw new Error('带查询参数的地址请使用浏览器直连');
    url.hash = '';
    const proxy = {
        chat_completion_source: 'custom', custom_url: url.href.replace(/\/chat\/completions$/, ''),
        custom_include_headers: JSON.stringify(auth),
    };
    return { proxy };
}

export async function listModels(config, signal, getHeaders) {
    const { url, auth, proxy } = llmEndpoint(config);
    let response;
    if (proxy) {
        response = await request('/api/backends/chat-completions/status', proxy, getHeaders(), signal);
    } else {
        url.pathname = url.pathname.replace(/\/chat\/completions$/, '/models');
        response = await fetch(url, { method: 'GET', signal, headers: { ...auth, Accept: 'application/json' } });
        if (!response.ok) throw new Error('模型列表请求失败 · HTTP ' + response.status);
    }
    const json = await response.json();
    const rows = Array.isArray(json) ? json : json?.data ?? json?.models;
    if (!Array.isArray(rows)) throw new Error('未返回模型列表，请检查接口和密钥');
    const names = rows.map(row => typeof row === 'string' ? row : row?.id ?? row?.name)
        .filter(id => typeof id === 'string' && id.trim()).map(id => id.trim());
    if (!names.length) throw new Error('模型列表为空，请手动填写模型 ID');
    return [...new Set(names)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export async function ask(config, messages, signal, getHeaders) {
    const { url, auth, proxy } = llmEndpoint(config);
    const model = config.model.trim();
    if (!model) throw new Error('请填写 LLM 模型名称');
    const body = { model, messages, stream: false, temperature: config.temperature, max_tokens: config.tokens };
    const response = proxy
        ? await request('/api/backends/chat-completions/generate', { ...body, ...proxy }, getHeaders(), signal)
        : await request(url, body, auth, signal);
    const json = await response.json();
    const text = json.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('LLM 没有返回文字，请检查模型和输出长度');
    return text;
}

export function novelRequest(config, shot) {
    const medium = config.effort === 'medium';
    const [width, height] = config.size.split('x').map(Number);
    const seed = config.seed || crypto.getRandomValues(new Uint32Array(1))[0];
    const input = sceneCaption(shot.scene, '', config.style);
    const negative = config.negative.trim();
    const center = { x: 0.5, y: 0.5 };
    const characters = shot.characters.map(({ prompt, uc }) => ({ enabled: true, prompt, uc, center }));
    const caption = (base, field) => ({
        base_caption: base,
        char_captions: characters.map(c => ({ char_caption: c[field] || '', centers: [center] })),
    });
    return {
        input, model: medium ? 'nai-diffusion-5-full-medium' : 'nai-diffusion-5-full',
        action: 'generate', use_new_shared_trial: true,
        parameters: {
            params_version: 4, width, height, seed, scale: config.scale, n_samples: 1,
            steps: medium ? 14 : 23, sampler: 'k_euler_ancestral',
            deliberate_euler_ancestral_bug: false, prefer_brownian: true,
            ucPreset: 3, qualityToggle: true, tag_hint_qt: 1, tag_hint_uc_preset: 1,
            negative_prompt: negative, legacy: false, legacy_uc: false,
            use_coords: false, characterPrompts: characters,
            v4_prompt: { caption: caption(input, 'prompt'), use_coords: false, use_order: true },
            v4_negative_prompt: { caption: caption(negative, 'uc'), legacy_uc: false },
        },
    };
}

function bytesToBase64(bytes) {
    let str = '';
    for (let i = 0; i < bytes.length; i += 16384) str += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(str);
}

export async function decodeImage(buffer) {
    let bytes = new Uint8Array(buffer);
    if (bytes[0] === 80 && bytes[1] === 75) {
        if (!globalThis.JSZip) await import('/lib/jszip.min.js');
        const zip = await globalThis.JSZip.loadAsync(bytes);
        const entry = zip.file(/\.(png|jpe?g|webp)$/i)[0];
        if (!entry) throw new Error('NovelAI 压缩包中没有图片');
        bytes = await entry.async('uint8array');
    }
    let data;
    if ([137, 255, 82].includes(bytes[0])) {
        data = bytesToBase64(bytes);
    } else {
        const text = new TextDecoder().decode(bytes).trim();
        if (text.startsWith('{')) {
            const json = JSON.parse(text);
            data = json.image ?? json.images?.[0] ?? json.data?.[0]?.b64_json;
        } else data = text;
    }
    const base64 = typeof data === 'string' ? data.replace(/^data:image\/[\w+.-]+;base64,/, '').replace(/\s/g, '') : '';
    const format = base64.startsWith('iVBORw0KGgo') ? 'png' : base64.startsWith('/9j/') ? 'jpg'
        : base64.startsWith('UklGR') && atob(base64.slice(0, 16)).endsWith('WEBP') ? 'webp' : '';
    if (!format || !/^[\w+/]+={0,2}$/.test(base64)) throw new Error('NovelAI 未返回有效的 PNG、JPEG 或 WebP 图片');
    return { base64, format };
}

export function validateNovel(config) {
    if (!config.naiKey.trim()) throw new Error('请填写 NovelAI Token');
    return endpoint(config.naiUrl, '/ai/generate-image');
}

export async function draw(config, shot, signal) {
    const url = validateNovel(config);
    const body = novelRequest(config, shot);
    const response = await request(url, body, bearer(config.naiKey), signal);
    return { ...await decodeImage(await response.arrayBuffer()), seed: body.parameters.seed };
}

export async function queryQuota(config, signal) {
    const url = validateNovel(config);
    url.pathname = url.pathname.replace(/\/ai\/generate-image$/, '/user/subscription');
    const response = await fetch(url, {
        signal, headers: { ...bearer(config.naiKey), Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(response.status === 401 ? 'NovelAI 令牌无效或未授权' : 'HTTP ' + response.status);
    const { tier, active, usage, trainingStepsLeft } = await response.json();
    const percent = Number.isFinite(usage?.percent) ? usage.percent : null;
    const balance = value => value != null && Number.isFinite(Number(value)) ? Number(value) : null;
    const fixed = balance(trainingStepsLeft?.fixedTrainingStepsLeft);
    const purchased = balance(trainingStepsLeft?.purchasedTrainingSteps);
    const anlas = fixed === null && purchased === null ? null : (fixed ?? 0) + (purchased ?? 0);
    if (percent === null && anlas === null && tier == null) throw new Error('接口未返回订阅数据');
    return {
        tier: ['Free', 'Tablet', 'Scroll', 'Opus'][tier] ?? 'NovelAI', active,
        percent, negative: usage?.isNegative === true, seconds: usage?.timeUntilNextPercent,
        anlas, fixed, purchased, checked: new Date(),
    };
}
