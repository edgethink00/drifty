---
id: privacy-data
title: Privacy and your data
summary: Records stay on this computer. Delete a time range, hide apps and sites, skip private windows, or record only during set hours.
settings: [settings.privacy.deleteTitle, settings.privacy.excludedApps, settings.privacy.privateWindows, settings.recordingHours.enabled, settings.privacy.dataFolder]
card: setting
keywords: [개인정보, 프라이버시, 기록 삭제, 지우고, 지워, 삭제, 데이터 어디, 어디에 저장, 저장 위치, 데이터 폴더, 시크릿, 숨기, 기록 안 하, 기록하지 않, 기록 안 되게, privacy, delete, erase, where is my data, stored, data folder, incognito, private window, exclude, do not record, borrar, eliminar, privacidad, incógnito, supprimer, confidentialité, löschen, Datenschutz, 削除, プライバシー, シークレット, 删除, 隐私, 无痕]
sources: [docs ai-and-classification/privacy-boundary.mdx, app translations settings.privacy.*, app feedbackRequestTranslations.ts settings.recordingHours.* settings.privacy.privateWindows*]
---
## Where records live

Activity is stored on this computer. [[setting:settings.privacy.dataFolder]] shows the folder. Nothing from the timeline goes to profiles, leaderboards or teams. Device sync, AI classification and Chat each send data only in their own documented way.

## Controls

- [[setting:settings.privacy.deleteTitle]]: permanently removes records for a chosen time range on this computer. It cannot be undone, so suggest exporting first if they may want them.
- [[setting:settings.privacy.excludedApps]]: for apps and sites like password managers or banking. Their time is still counted, but names, titles and addresses are not saved. Existing records for an item can be deleted from the same list.
- [[setting:settings.privacy.privateWindows]]: windows a browser reports as private leave no time and no content.
- [[setting:settings.recordingHours.enabled]]: outside the set hours Drifty records nothing, not even which apps were open.
- Pausing from the menu bar or system tray stops recording until it resumes.

## Easy to confuse

- Hiding an app does not block it. Blocking is not available; see Automatic close.
- Quiet hours stops alerts but keeps recording. Recording hours stops recording.

## Common questions

- *Does Drifty record my screen?* The timeline is built from app, site, window title and time. Anything that reads the screen needs the system Screen Recording permission and has its own rows in Settings, so point there instead of answering yes or no.
- *Can Chat delete records?* No. Chat cannot change records or settings.
- *Can I delete just one app's history?* Yes, add it to the hidden list and delete its existing records there.
