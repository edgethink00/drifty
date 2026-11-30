---
id: block-sites
title: Blocking sites and apps
summary: Drifty has no block list or app timers. Marking a site or app as Drift lets alerts and Automatic close act on it.
settings: [classification.rules.title, settings.notifications.extreme, settings.privacy.excludedApps]
card: setting
keywords: [차단, 막기, 막아, 막는, 막을, 블록, 금지, 사용 제한, 타이머, 시간 제한, url, block, blocker, blocking, ban, limit, timer, bloquear, temporizador, limitar, bloquer, sperren, ブロック, 制限, 屏蔽, 限制]
sources: [docs control/nudges.md, docs ai-and-classification/correct-classifications.md, app translations settings.privacy.excludedItems*]
---
## What Drifty does instead

Drifty does not keep a URL block list, and it has no timers that lock an app after a set time. It reacts to drift instead:

1. Mark the site or app as **Drift** in [[setting:classification.rules.title]]. This works without an AI connection and applies to past and future records.
2. Turn on [[setting:settings.notifications.extreme]] (Always, or During sessions) to close it when drift keeps coming back. Drift alerts alone show a card without closing anything.
3. For a set stretch of time, start a focus session from the menu bar or system tray.

## Easy to confuse

[[setting:settings.privacy.excludedApps]] does not block anything. It stops Drifty from saving the names, titles and addresses of those apps and sites; their time is still counted. Use it for things like password managers or banking.

## Common questions

- *How do I make it close a site of my choice?* Mark the site as Drift, then turn on Automatic close.
- *Can I set a daily limit for an app?* No. Drift alert timing sets how long drift continues before an alert or a close, not a daily allowance.
- *Can Chat block a site for me?* No, Chat cannot change apps or browsers.
