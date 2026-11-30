---
id: focus-sessions
title: Focus sessions
summary: A timed stretch or pomodoro started from the menu bar or system tray; drift alerts come sooner and Automatic close can act only during it.
settings: [settings.notifications.extreme]
card: control
keywords: [집중 세션, 세션 시작, 뽀모도로, 타이머, 집중 모드, focus session, pomodoro, focus mode, timer, sesión de enfoque, séance de concentration, Fokussitzung, 集中セッション, ポモドーロ, 专注模式, 番茄钟]
sources: [app src-tauri/src/focus_session.rs, app src-tauri/src/tray.rs, app focusSession.ts, app focusSessionTranslations.ts]
---
## Start and end

Open the Drifty icon in the Mac menu bar or the Windows system tray and choose **Start Focus Session**:

- a single stretch of 30 minutes, 1, 2 or 4 hours, or a length you type;
- a pomodoro of 25 + 5 or 50 + 10 minutes for 4 rounds, or your own focus, break and rounds.

The time left shows in the menu bar and in the Drifty window's title bar. End it early from the same menu or the title bar timer. A summary card shows when it ends.

## What changes during a session

- Drift alerts are on even when switched off in Settings, and come after at most 30 seconds of drift.
- Quiet hours do not pause a focus stretch.
- [[setting:settings.notifications.extreme]] set to **During sessions** closes drift only now. The first session asks whether to turn this on.
- During a pomodoro break there are no alerts or closes, and the pet rests.

## Common questions

- *How do I start one?* From the menu bar or system tray icon. There is no start button inside Chat.
- *Does a session block apps?* No, it makes alerts sooner and lets Automatic close act if it is set to During sessions or Always.
