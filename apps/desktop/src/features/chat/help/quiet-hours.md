---
id: quiet-hours
title: Quiet hours
summary: A daily window that pauses drift alerts, Automatic close, celebrations and the day review. Tracking continues.
settings: [settings.quietHours.enabled]
card: setting
keywords: [조용한 시간, 방해 금지, 밤에, 새벽, 알림 끄, 알림 멈, 알림 안 오, quiet hours, do not disturb, at night, mute, horas de silencio, no molestar, heures calmes, Ruhezeiten, おやすみ, 静音, 勿扰]
sources: [docs control/companion.md, docs control/nudges.md, app translations settings.quietHours.*, app focusSession.ts quietHoursBypassed]
---
## What it does

[[setting:settings.quietHours.enabled]] sets one daily window, such as 22:00 to 08:00. During it Drifty does not show drift alerts, does not close anything, and holds back celebrations and the day review. Tracking continues, so the timeline stays complete.

A drift that started during quiet hours is raised as soon as the window ends.

## Exceptions

- A focus session started during quiet hours still works. Its focus stretch brings alerts and, if set, Automatic close.
- There is one window per day. Different hours for weekdays and weekends are not supported.

## Easy to confuse

- Quiet hours keeps recording. To stop recording outside certain hours, use [[setting:settings.recordingHours.enabled]]. Outside those hours Drifty records nothing.
- To turn alerts off at all times, switch off [[setting:settings.notifications.showDriftAlerts]].
- Pausing tracking from the menu bar or system tray stops both alerts and recording until it resumes.

## Common questions

- *Can it stay quiet at night but still track?* Yes, that is what quiet hours does.
- *Why did an alert come right at 8 AM?* Drift that began during quiet hours is raised when the window ends.
