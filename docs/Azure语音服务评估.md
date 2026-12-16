# Azure Speech 评估

对应上周周报（2026/12/4—2026/12/9）计划：“评估 Azure Speech 等正式商用语音服务，明确成本、稳定性和接口替换方案。”

评估日期：2026年12月16日。当前播报仍默认使用 `msedge-tts`，晓晓音色 `zh-CN-XiaoxiaoNeural`，语速 `0.88`。本次没有 Azure 语音资源密钥，因此没有调用 Azure，也不能报告 Azure 的实测时延或成功率。

## 成本

来源：

- [Azure Speech 定价页](https://azure.microsoft.com/en-us/pricing/details/speech/)：免费层 F0 的神经网络文本转语音为每月 50 万字符。
- [Azure 零售价格接口](https://prices.azure.com/api/retail/prices)：标准神经网络文本转语音 `S1 Neural Text To Speech Characters` 在 `eastus`、`eastasia`、`southeastasia` 均为每 100 万字符 15 美元。价格会随区域和协议变化，这里不是报价。
- [文本转语音计费说明](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/text-to-speech)：按成功处理请求中的字符计费，字母、数字、空格和标点都计入；每个汉字按 2 个字符计费。SSML 标记除 `<speak>` 和 `<voice>` 外也计费。

按上述规则估算，不含 SSML 标记：

- 132 个汉字的长回答样例，若全部按汉字计，约为 264 个计费字符。
- 免费层每月 50 万计费字符，约相当于 25 万个汉字。
- 超出免费层后，100 万个计费字符的标价是 15 美元，约相当于 50 万个汉字。

由世纪互联运营的 Azure 中国区价格没有在这次查询里核对，不能套用上面的美元标价。

## 稳定性

当前 `msedge-tts` 是社区实现的免密钥在线接口，没有官方服务保障。2026年12月16日在本机独立进程中，对同一段文本做冷启动测量，每次进程缓存为空：

| 文本 | 方式 | 次数 | 首次音频块中位数 | 范围 | 全部完成中位数 | 失败 |
| --- | --- | --- | --- | --- | --- | --- |
| 14 字 | 整段返回 | 5 | 559 ms | 291–848 ms | 559 ms | 0 |
| 14 字 | 流式返回 | 5 | 197 ms | 151–246 ms | 314 ms | 0 |
| 132 字 | 整段返回 | 5 | 809 ms | 742–893 ms | 809 ms | 0 |
| 132 字 | 流式返回 | 5 | 244 ms | 205–300 ms | 778 ms | 0 |

这里的首次音频块是服务端收到第一段音频的时间，不是浏览器开始出声的时间。样本只有 5 次，只能说明这一次测量里流式首块更早，不能写成长期稳定结论。20 次调用全部成功，也不能证明第三方接口长期可用。

Azure 官方配额见 [配额和限制](https://learn.microsoft.com/zh-cn/azure/ai-services/speech-service/speech-services-quotas-and-limits)：

- 免费层实时文本转语音每 60 秒最多 20 次，且不能调整。
- 标准层默认每秒 30 次，可以申请上调。
- 单次请求生成的音频最长 10 分钟。
- 标准语音出现 HTTP 429 时，常见原因是该区域该音色的后端容量不足，不一定是配额本身。

这些是官方限制，不是本项目对 Azure 的实测稳定性。

## 接口替换

当前服务端入口仍是 `POST /api/speech/synthesize`。前端不直接连接语音厂商。

已增加可关闭的适配器 `server/services/azureSpeechProvider.js`：

- 默认 `SPEECH_TTS_PROVIDER` 为空或 `edge`，继续走 `msedge-tts`。
- 设置 `SPEECH_TTS_PROVIDER=azure`，并提供 `AZURE_SPEECH_KEY`，以及 `AZURE_SPEECH_REGION` 或 `AZURE_SPEECH_ENDPOINT` 后，改为请求官方 REST 接口。
- 请求体是 SSML，音色和语速沿用当前的 `zh-CN-XiaoxiaoNeural` 和 `0.88`。
- 输出格式是 `audio-24khz-48kbitrate-mono-mp3`，与现在的 MP3 播放一致。
- 选择 Azure 但缺少密钥或区域时返回错误，不会悄悄退回 `msedge-tts`。
- 中国区如果使用自定义终结点，通过 `AZURE_SPEECH_ENDPOINT` 指定，不假定全球区域地址可用。

替换前还需要：申请语音资源、用真实密钥做一次合成、比较晓晓音色和 0.88 语速是否听感一致，并确认中国区终结点和价格。这些都还没有做。
