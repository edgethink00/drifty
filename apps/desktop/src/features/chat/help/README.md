# Chat help guides

These files tell Chat how Drifty itself works, so it can answer questions such
as "can the pet close Reels?", "how do I block a site?" or "where is my cat?".
They are written for the model, in English. Chat writes its reply in the
app's language, and each setting reference becomes the menu path in that same
language.

## How Chat uses them

Every question carries two layers from this folder:

1. **The index.** One line per guide, built from each file's `title` and
   `summary`. It is always included and stays under about 1,000 tokens, so
   Chat knows every feature exists even when the question matches no keyword.
2. **The guides that match.** The app scores the question against each guide's
   `keywords` and the titles and descriptions of its `settings`, and adds the
   body of the best one or two. A question about records gets none.

The model never opens these files itself. Drifty Cloud has no file access and
the Codex and Claude connections run without it, so the app chooses the
guides and includes them in the request, the same way for all three.

## File format

```markdown
---
id: block-sites
title: Blocking sites and apps
summary: One line for the index. Say what the feature does and where it lives.
settings: [classification.rules.title, settings.notifications.extreme]
card: setting
keywords: [차단, 막는, 사이트 막, block, bloquear, bloquer, sperren, ブロック, 屏蔽]
sources: [docs control/nudges.md, app settingsSearchCatalog.ts]
---
Body: what it does, how to turn it on, when it acts and when it does not,
then common questions.
```

- `settings` lists settings search IDs. The first one is the card Chat shows
  under the answer. A test fails when an ID is not in `SETTINGS_SEARCH_ENTRIES`.
- `card` is `control` when Chat shows the live control (Automatic close,
  Export) and `setting` for the default card with the setting's name,
  description and View in Settings.
- `keywords` are comma-separated phrases people actually type, in Korean,
  English and the other app languages, including casual forms. A phrase in
  plain ASCII matches whole words only, so `cat` does not match "category".
  Other phrases match inside words, so `닫아` also matches "닫아줘". Leave out
  words that are common in questions about records, such as 시간, 집중 or
  기록 on their own, or every records question gets a guide. Keywords only
  help matching; the model does not see them.
- `sources` names the manual page or app file each fact came from, so a
  later change can be traced back.

## Writing rules

- Write facts the current app does. When the manual and the app disagree,
  follow the app and update the manual separately.
- Refer to a setting as `[[setting:ID]]`. The app replaces it with the path in
  the reply language, for example "설정 → 컴패니언 및 알림 → 딴짓 자동 닫기".
  Never type a setting name by hand.
- Say what Drifty does not do as plainly as what it does. Wrong "there is no
  such feature" answers were the most common product-help failure.
- Chat cannot see this person's settings or act on their computer. Write about
  the feature; the card shows their current state.
- Keep each body under about 300 words. Common questions come from real Chat
  questions, reworded so nobody can be identified.
- When a feature changes, update its guide in the same pull request.
