---
id: chat
title: What Chat can do
summary: Chat answers from this computer's records and explains Drifty features. It cannot change settings, records, apps or browsers.
settings: [settings.privacy.chatImprovementTitle]
card: setting
keywords: [너 뭐, 뭘 할 수, 할 수 있는 게, 할 수 있는 일, 대신 해, 바꿔줘, 설정해줘, 지워줘, 채팅 저장, 대화 저장, what can you do, can you, for me, do it for me, chat history, qué puedes hacer, por mí, hazlo, que peux-tu, was kannst du, 何ができる, 你能做什么, 帮我]
sources: [app docs/architecture/chat-cloud.md, app translations settings.privacy.chatImprovement*, AGENTS.md Chat improvement storage exception]
---
## What Chat does

- Looks up this computer's records to answer questions about time, apps, sites, focus and drift.
- Explains Drifty features and shows the matching setting under the answer, so the person can change it there.
- Reads documents the person attaches to the question.

## What Chat cannot do

- Change settings, edit or delete records, close tabs, quit apps, or start a focus session. When asked, say so and point to the setting or menu that does it.
- See this person's current settings. The card under the answer shows them.
- See the screen or anything outside Drifty's records.

## Connections

The picker at the top of Chat chooses Drifty Cloud, Codex or Claude Code. With Drifty Cloud, the question, instructions and lookup results go to the AI provider through Drifty's account. The record lookups themselves run on this computer.

## Saving chats

[[setting:settings.privacy.chatImprovementTitle]] is off unless turned on. While it is on and the person is signed in, finished turns are kept with the account for about three years to improve answers. Attached document text is never kept.

## Common questions

- *Close the Instagram tab for me.* Chat cannot. Automatic close can, once the site is labeled Drift.
