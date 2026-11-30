---
id: automatic-close
title: Automatic close
summary: Closes a drifting browser tab or quits a drifting app when drift keeps coming back. Modes are Off, During sessions and Always.
settings: [settings.notifications.extreme]
card: control
keywords: [자동 닫기, 자동으로 닫, 닫아, 닫혀, 닫히, 닫게, 안 닫, 꺼지게, auto close, auto-close, close the tab, closes, cerrar, cierre, cierra, fechar, fermer, schließen, 閉じ, 关闭]
sources: [docs control/nudges.md, docs troubleshooting/tracking.md, app focusSessionTranslations.ts autoClose.mode.*]
---
## What it does

When drift keeps coming back, Drifty closes the drifting browser tab or quits the drifting app, then takes you back to your work. Unsaved work in that tab or app can be lost, so turning it on asks for confirmation first.

It lives in [[setting:settings.notifications.extreme]]. The same setting also appears in Settings → Desktop pet.

- **Off**: nothing closes. A focus session still shows drift alerts.
- **During sessions**: closes only while a focus session is running.
- **Always**: closes at any time and also turns on drift alerts.

## When it acts

Only on drift, and only on the tab or app in front when the drift alert timing ends. Something has to label it drift first:

- the AI connection labels it drift,
- the person marked that site or app as Drift in App & site rules, or
- a short-video feed (YouTube Shorts, Instagram Reels, TikTok) is watched for at least 60 seconds without a break and past the drift alert timing, unless it was labeled Focus or Neutral.

## When it does not act

Anything labeled Focus or Neutral, including pages marked Not a drift; communication apps and pages; other tabs and windows; quiet hours; a paused tracker; a pomodoro break; and browsers Drifty cannot control.

Supported browsers on Mac: Safari, Chrome, Edge, Arc, Brave, Chromium, Opera, Vivaldi, Whale, Aside, Firefox, Floorp, Zen. On Windows: Chrome (Beta, Dev, Canary), Edge, Brave, Firefox (Developer Edition), Floorp, Waterfox.

## Common questions

- *Does the pet close Reels?* The pet alone does not. With Automatic close on, the pet runs to the tab first, and catching or petting it keeps the tab open. With the pet off, Automatic close still closes the tab.
- *Why didn't it close?* Usually one of: the mode, the label (Unclassified or Focus), the tab was not in front, quiet hours or a session break, or the browser. Chat cannot see what happened at that moment.
- *Can you close this tab for me now?* Chat cannot act on tabs or apps. Automatic close does that on its own.
