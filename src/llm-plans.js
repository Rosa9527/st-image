export const llmDefaults = {
    llmUrl: '', llmKey: '', model: '', proxy: true, thinking: 'default', temperature: 0.5, tokens: 20000,
};

// The active connection lives in the original top-level settings. Only inactive
// plans need a separate snapshot. Never carry a missing field over from another API.
function connection(source) {
    return Object.fromEntries(Object.entries(llmDefaults).map(([key, fallback]) => [key, source[key] ?? fallback]));
}

export function initPlans(settings) {
    settings.llmPlanName ??= '默认方案';
    settings.otherLlmPlans ??= [];
    Object.assign(settings, connection(settings));
    return settings;
}

export function planNames(settings) {
    return [settings.llmPlanName, ...settings.otherLlmPlans.map(plan => plan.name)]
        .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
}

export function switchPlan(settings, name) {
    if (settings.llmPlanName === name) return;
    const plans = settings.otherLlmPlans;
    const index = plans.findIndex(plan => plan.name === name);
    if (index < 0) throw new Error('找不到该 API 方案');
    const next = plans[index];
    plans[index] = { name: settings.llmPlanName, ...connection(settings) };
    Object.assign(settings, connection(next), { llmPlanName: name });
}

export function savePlan(settings, action, input) {
    const name = input.trim();
    if (!name) throw new Error('请填写方案名称');
    if (action === 'rename' && settings.llmPlanName === name) return;
    if (planNames(settings).includes(name)) throw new Error('此方案名称已存在');
    if (action === 'rename') {
        settings.llmPlanName = name;
        return;
    }
    const values = action === 'copy' ? connection(settings) : llmDefaults;
    settings.otherLlmPlans.push({ name, ...values });
    switchPlan(settings, name);
}

export function deletePlan(settings) {
    if (!settings.otherLlmPlans.length) throw new Error('至少保留一个 API 方案');
    const next = settings.otherLlmPlans.pop();
    Object.assign(settings, connection(next), { llmPlanName: next.name });
}
