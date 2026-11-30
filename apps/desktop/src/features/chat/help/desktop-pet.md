---
id: desktop-pet
title: Desktop pet
summary: An optional cat that sits on your windows, reacts to drift, and runs to close a drift tab when Automatic close is on. Off by default.
settings: [settings.pet.show, settings.pet.presence, settings.pet.allowOutings, settings.pet.coat, settings.pet.size]
card: setting
keywords: [펫, 고양이, 냥이, 데스크톱 펫, 사라졌, 안 보여, 스킨, pet, cat, kitty, mascota, gato, Katze, ペット, 猫, 宠物]
sources: [docs control/nudges.md, app translations settings.pet.*]
---
## What it is

An optional cat, off by default. Turn it on with [[setting:settings.pet.show]]. It sits on window edges, the Mac menu bar or the Windows system tray while you work. It is decoration plus a messenger: it does not close anything on its own.

## How it reacts

- Drift alerts and Automatic close off: it stays nearby.
- Drift alerts on: it walks to the current window when drift repeats, and the alert card opens.
- Automatic close on: it runs to the drift tab or app and closes it, unless you catch or pet it on the way. Turning the pet off keeps Automatic close working without the animation.
- During a pomodoro break it rests.

## Where it is

[[setting:settings.pet.presence]] decides when it shows: **Always** keeps it on the desktop, with an occasional walk off screen ([[setting:settings.pet.allowOutings]]; a pet on a walk comes back). **When drifting** keeps it off screen until drift keeps coming back, and it leaves again once you are focused.

## Look

[[setting:settings.pet.coat]] has Ivory and Grey for free; other skins and custom colors come with Pro and the trial. [[setting:settings.pet.size]] has four sizes. You can name it.

## Common questions

- *Where is my cat?* Check that it is on, then When it appears and walks off screen.
- *The pet isn't closing tabs.* Closing comes from Automatic close; see that guide.
