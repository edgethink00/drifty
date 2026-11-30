---
id: drift-alerts
title: Drift alerts and the Companion card
summary: A card near the menu bar or system tray when drift continues past the alert timing, with Return to focus, Take a break and Not a drift.
settings: [settings.notifications.showDriftAlerts, settings.notifications.timing, settings.notifications.macosNotification, settings.alarmCopy.label]
card: setting
keywords: [딴짓 알림, 알림, 경고, 컴패니언, 너무 자주, 안 와, 안 떠, 알림 문구, alert, alerts, notification, companion card, too often, alerta, aviso, notificación, alerte, Benachrichtigung, 通知, アラート, 提醒]
sources: [docs control/companion.md, docs control/nudges.md, app driftAlarmData.ts DRIFT_ALERT_DELAY_OPTIONS]
---
## What it does

With [[setting:settings.notifications.showDriftAlerts]] on, a Companion card appears near the Drifty icon in the menu bar or system tray when activity labeled drift continues. It offers:

- **Return to focus**: back to the last focus app or page.
- **Take a break**: counts the interruption as rest.
- **Not a drift**: corrects the label so later alerts treat it as work.

## Timing and repeats

[[setting:settings.notifications.timing]]: Instant, 30 seconds (default), 1, 2, 5, 10, 15 or 30 minutes. After the first alert it reminds again at 3 and 5 minutes, then every 10 minutes. During a focus session alerts come after at most 30 seconds.

## Other options

- [[setting:settings.notifications.macosNotification]] also sends a system notification. When the card cannot be shown, Drifty sends one anyway.
- [[setting:settings.alarmCopy.label]] edits each card's title, text and buttons.
- Quiet hours pause alerts for a daily window.

## Common questions

- *Alerts are too frequent.* Choose a longer timing, mark work sites Not a drift, or turn alerts off.
- *Alerts never appear.* Check the switch, quiet hours, a paused tracker, and that the activity is labeled drift (Unclassified activity does not alert).
