# ST Image · 剧情插图

为 SillyTavern 的角色回复逐段配图。酒馆主模型正常写剧情，独立的第三方 LLM 阅读最新一轮、规划分镜，插件把提示词插入原文，再按阅读顺序调用 NovelAI Diffusion V5 Full。默认使用 **Medium**，每次只请求一张图片。

## 安装和试画

1. 在酒馆的 **扩展 → 安装扩展** 粘贴 `https://github.com/Rosa9527/st-image`。已安装的用户可在扩展管理中更新。完成后刷新页面。
2. 点击右侧羽毛悬浮球，或从扩展设置打开 **ST Image · 剧情插图**。拖动悬浮球可改变位置。
3. 在 **LLM** 填入独立的文本模型 API 地址、密钥和模型 ID。点 **测试 LLM 连接**，这会发送一条简短的文本请求。
4. 在 **NovelAI** 填入访问令牌。默认使用官网地址、Medium、832 × 1216、CFG 7、随机种子。
5. 在 **总览** 把每轮上限调到 1，打开一段已有角色回复的聊天，点击 **分析最新剧情 / 续画**。想先检查提示词，可以先关闭 **插入分镜后自动绘制**，再从对应段落点 **查看提示词 / 绘制**。
6. 满意后打开 **自动分析角色新回复** 和 **插入分镜后自动绘制**。每轮上限可设 1–10，初始值为 5。短剧情可能只选一两个镜头。

v0.2 专注于独立 LLM 和 NovelAI，已移除 v0.1 的通用 Images 和 SD WebUI 入口。升级时保留原固定画风，旧配置存放在 `extensionSettings.stImage.legacy`。自动分析默认关闭，两个服务的密钥需分别设置。旧版生成的原生图片附件仍由酒馆显示。

## 两个接口

| 模块 | 约定 |
| --- | --- |
| LLM | OpenAI 兼容 Chat Completions，支持 `https://example.org/v1` 或完整的 `/chat/completions` 地址，使用非流式文字响应。默认经酒馆转发，可关闭转发改为浏览器直连。 |
| NovelAI | 浏览器直连 `https://image.novelai.net/ai/generate-image`，支持自定义同协议地址。返回 ZIP、PNG、JPEG、WebP 或 JSON 中的 Base64 图像。 |
| Medium | `nai-diffusion-5-full-medium`，14 步，Euler Ancestral，参数版本 4，不发送 CFG Rescale 和精准角色参考。 |
| High | `nai-diffusion-5-full`，23 步，Euler Ancestral。 |

直连接口需允许酒馆页面的跨域请求。使用 HTTPS 酒馆时，请使用 HTTPS 接口。生图请求的正负提示词均有基础层和角色层，角色坐标自动排列。

## 分镜预设

内置中文预设可直接使用。**提示词 → 导入 JSON** 支持 st-chatu8 上下文预设，例如 `st_chatu8_test_context_NAI_V5_2.1.json`。导入会替换当前编辑框，建议先导出自己的修改。导出仅包含预设文本，不含 API 配置。

- 导入时读取第一个含 `entries` 的配置，合并启用的常驻文本条目，跳过禁用项。暂不执行关键词触发、工具调用或原插件的脚本。
- `{{正文}}` 对应带临时行号的最新角色回复，`{{上下文}}` 包含本轮玩家输入和设定数量的额外历史消息。思考块、代码围栏、旧插图标记和折叠块会被过滤。
- `{{角色启用列表}}` 取自手填的角色设定，`{{用户需求}}` 包含选镜偏好和张数上限。世界书与通用角色、服装库尚未接入，对应占位符替换为空。
- 插件补充 XML 输出规则。`paragraph` 指向正文行号，`regex` 是逐字摘录的原文片段，按字面匹配。旧预设只提供唯一的原文片段也可定位。格式错误或定位有歧义时暂停，保留原文，可在 **日志** 检查上次模型输出。

一个简化的返回示例

```xml
<images>
  <image>
    <paragraph>2</paragraph>
    <regex>晨雾慢慢漫过港口</regex>
    <title_styled>归港</title_styled>
    <prompts>
      <scene_composition>1girl, solo, harbor, mist, wide shot</scene_composition>
      <character_1><prompt>girl, navy coat, carrying a suitcase</prompt></character_1>
    </prompts>
  </image>
</images>
```

## 保存、停止与恢复

- 整轮按顺序执行。LLM 取词结束后先保存全部分镜，然后逐张生图、上传、写回、保存。连接测试、手动补画和重绘也进入同一队列。支持 Web Locks 的浏览器还会在同源标签页间互斥。跨浏览器、跨设备和其他插件的调用不在此队列内。
- 停止任务会丢弃未写回的结果，等待已发送的生成请求结束。切换聊天会清空等待项。回复被删除、编辑或切换候选后，过期结果不会写回。每个模型请求最长等待 5 分钟。
- 请求失败后暂停，不自动重发。确认服务端已停止处理，修正配置后在 **任务** 页恢复队列。对最新回复点击 **分析最新剧情 / 续画** 只补缺图。更早的楼层可点击具体分镜手动绘制。
- 提示词以 `STIMG` 标记写入原消息，酒馆生成拦截器会在发送给主模型前去掉标记。图片保存在酒馆用户目录的 `user/images/st-image/`，路径与种子写入对应候选回复。点击图片可查看大图，单张重绘成功后才替换旧图。
- 适用于标准聊天正文。第三方翻译替代文本、特殊 iframe 排版暂不处理。已写入的标记需要插件保持启用才能渲染及过滤。

## 开发

原生 ES 模块，无需构建。ZIP 解码使用酒馆自带的 JSZip。使用 Node.js 22 或更新版本运行 `npm test`。

| 模块 | 职责 |
| --- | --- |
| `index.js` | 酒馆事件、生成拦截器、上传 |
| `src/illustrator.js`、`src/queue.js` | 分镜流程、串行调度、写回校验 |
| `src/prompt.js`、`src/story.js` | 预设、XML、原文定位和标记 |
| `src/providers.js` | LLM、NovelAI V5 参数和图片解码 |
| `src/settings.js`、`src/renderer.js` | 悬浮球、设置、进度与行内图片 |

已在 SillyTavern 1.19.1 和 Chromium 中使用模拟服务响应验证。真实模型的画面效果、账户权限及服务商兼容性仍需实测。
