---
id: correct-classifications
title: Correcting classifications
summary: Fix a wrong category or Focus/Neutral/Drift label once for an app, site, window title or page. Saved choices live in App & site rules.
settings: [classification.rules.title, settings.categories.title, settings.categories.productivity]
card: setting
keywords: [분류, 잘못 분류, 틀렸, 틀린, 카테고리 바꾸, 카테고리 수정, 공부인지, 오락인지, 공부로, 오락으로, 딴짓 아님, 딴짓이 아닌, 규칙, wrong label, misclassified, classification, classify, change category, not a drift, clasificación, categoría, estudio, entretenimiento, classificação, estudo, entretenimento, catégorie, Kategorie, 分類, カテゴリ, 分类, 类别]
sources: [docs ai-and-classification/correct-classifications.md, docs ai-and-classification/privacy-boundary.mdx, app settingsSearchCatalog.ts]
---
## Ways to correct

- **One stretch:** click a block or activity in Your Day or Your Week and change its category or productivity in the details on the right.
- **An app or site everywhere:** in the Classification tab, pick the app or site and set its category and Focus, Neutral or Drift. This applies to matching past and future records.
- **One window title or page:** a detail correction applies only to that window title or exact page address. Use this when one site holds both work and leisure.
- **From an alert:** **Not a drift** on the Companion card teaches the same thing when the work was part of the task.

Saved choices are in [[setting:classification.rules.title]]. Each can be edited, switched off or removed. Switching off or removing one clears the labels it gave existing records. One-time corrections stay.

## Guiding the AI

In [[setting:settings.categories.title]] each category and productivity level can have a description. The AI reads these descriptions, so writing "lecture and tutorial videos" under Study helps it sort similar pages later. Names and levels can be added or renamed in [[setting:settings.categories.productivity]] and the same editor.

## Common questions

- *How does it tell YouTube study from entertainment?* The AI reads the app, site and, when allowed, the window title and page address. For a site used both ways, correct individual videos or pages with detail corrections and add category descriptions. A site-wide rule would label every video the same.
- *Do corrections change past days?* App and site corrections do. Charts follow after the next classification pass.
- *Does correcting need an AI connection?* No.
