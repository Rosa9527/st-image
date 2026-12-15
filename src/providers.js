function endpoint(value, provider) {
    let url;
    try {
        url = new URL(value.trim());
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch {
        throw new Error('请填写完整的 HTTP 或 HTTPS 生图地址');
    }
    const base = url.pathname.replace(/\/+$/, '');
    if (provider === 'webui') {
        url.pathname = base.endsWith('/sdapi/v1/txt2img') ? base : base + '/sdapi/v1/txt2img';
    } else {
        url.pathname = base.endsWith('/images/generations') ? base : (base || '/v1') + '/images/generations';
    }
    return url;
}

export function buildRequest(settings, prompt) {
    const { provider, model, size } = settings;
    const { address, key } = settings[provider];
    const url = endpoint(address, provider);
    const headers = { 'Content-Type': 'application/json' };
    if (key.trim()) headers.Authorization = 'Bearer ' + key.trim();

    const body = { prompt };
    if (provider === 'webui') {
        [body.width, body.height] = size.split('x').map(Number);
        body.batch_size = 1;
        body.n_iter = 1;
    } else {
        if (!model.trim()) throw new Error('请填写生图模型名称');
        Object.assign(body, { model: model.trim(), size, n: 1 });
    }
    return { url, headers, body };
}

function decodeImage(value) {
    const base64 = value.replace(/^data:image\/[^,]+;base64,/i, '').replace(/\s/g, '');
    if (/^[\w+/]+={0,2}$/.test(base64) && base64.length % 4 !== 1) {
        if (base64.startsWith('iVBORw0KGgo')) return { base64, format: 'png' };
        if (base64.startsWith('/9j/')) return { base64, format: 'jpg' };
        if (base64.startsWith('UklGR') && atob(base64.slice(0, 16)).slice(8) === 'WEBP') {
            return { base64, format: 'webp' };
        }
    }
    throw new Error('返回的图片无效，支持 PNG、JPEG 和 WebP');
}

async function readImage(response) {
    if (!response.ok) throw new Error('下载图片失败，HTTP ' + response.status);
    const blob = await response.blob();
    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
    return decodeImage(dataUrl.split(',')[1]);
}

async function request(url, options) {
    try {
        return await fetch(url, { ...options, credentials: 'omit' });
    } catch (error) {
        if (options.signal?.aborted) throw error;
        const target = options.method === 'POST' ? '生图接口' : '图片下载地址';
        throw new Error(target + '无法访问，请检查网络、地址和跨域设置');
    }
}

export async function generateImage(settings, prompt, signal) {
    const { url, headers, body } = buildRequest(settings, prompt);
    const response = await request(url, {
        method: 'POST', headers, body: JSON.stringify(body), signal,
    });
    if (response.ok && response.headers.get('content-type')?.startsWith('image/')) {
        return readImage(response);
    }
    const json = await response.json().catch(() => null);
    if (!response.ok || json?.error) {
        const detail = json?.error?.message || json?.detail || json?.error;
        const reason = typeof detail === 'string' ? detail.slice(0, 180) : '请核对地址、密钥和模型';
        throw new Error('生图失败，HTTP ' + response.status + ' · ' + reason);
    }
    const item = json?.data?.[0];
    const image = item?.b64_json || json?.images?.[0] || item?.url;
    if (typeof image !== 'string') throw new Error('接口没有返回图片，请核对所选协议和地址');
    if (/^https?:\/\//i.test(image)) {
        // Signed download links belong to a separate origin. Never forward provider headers.
        const file = await request(image, { signal });
        return readImage(file);
    }
    return decodeImage(image);
}
