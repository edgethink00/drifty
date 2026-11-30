---
id: ai-connection
title: Choosing the AI connection
summary: Classification runs on Drifty Cloud, Local AI on this computer, an OpenAI, Anthropic or OpenRouter key, or a custom endpoint. Switch any time in AI settings.
settings: [settings.ai.modelBeingUsed, settings.ai.openAiApiKey, settings.ai.anthropicApiKey, settings.ai.openRouterApiKey, settings.ai.customEndpoint]
card: setting
keywords: [ai 연결, 인공지능, 로컬 ai, 로컬 모델, 클라우드, api 키, 오픈ai, 앤트로픽, 오픈라우터, 오프라인, 인터넷 없, 배터리, 충전, local ai, local model, drifty cloud, api key, openai, anthropic, openrouter, offline, battery, charging, ia local, modelo local, sin conexión, batería, IA locale, hors ligne, KI lokal, Akku, ローカル, オフライン, バッテリー, 本地模型, 离线, 电池, ชาร์จ, แบตเตอรี่]
sources: [docs ai-and-classification/choose-your-ai.md, docs ai-and-classification/privacy-boundary.mdx, app translations ai.resources.localImpact]
---
## The choices

All are in [[setting:settings.ai.modelBeingUsed]].

- **Drifty Cloud:** hosted by Drifty, nothing to install. Part of Pro, and new accounts can start with a trial. Only minimized activity fields leave the computer.
- **Local AI:** runs on this computer after a one-time model download. Classification data never leaves the device and there is no provider fee. It uses memory and can increase battery use and heat.
- **Own key:** [[setting:settings.ai.openAiApiKey]], [[setting:settings.ai.anthropicApiKey]] or [[setting:settings.ai.openRouterApiKey]]. Billed by that provider. Typing a key makes that provider the one in use.
- **Custom endpoint:** [[setting:settings.ai.customEndpoint]] for an OpenAI-compatible server someone already runs.

## Offline

Recording continues without internet. Cloud and own-key classification wait and catch up when the connection returns. Local AI keeps classifying once its model is ready.

## What is not available

Local AI has no battery or charging condition. It cannot be set to run only while charging. Switching to another connection while on battery is the manual alternative.

## Common questions

- *Which should I pick?* Local AI keeps everything on the computer and is free. Cloud needs no setup and does not use this computer's memory.
- *Is my activity sent anywhere?* Only with Cloud, an own key or a custom endpoint, and only minimized fields. The AI privacy settings choose which optional fields go.
- *Does this AI answer Chat?* No. Chat has its own connection picker at the top of Chat.
