<!--
Chat help: how Drifty itself works.

The app sends this whole file with every Chat request, after the Chat
instructions, on all three connections (Drifty Cloud, Codex, Claude Code).
HTML comments are removed before sending. Nothing here is chosen per question.

Writing rules
- Write what the current app does. When the manual and the app disagree,
  follow the app and fix the manual separately.
- Refer to a setting as [[setting:ID]], using an ID from
  SETTINGS_SEARCH_ENTRIES. The app replaces it with the menu path in the app's
  language, and a test fails on an unknown ID. Never type a setting name by hand.
- Say what Drifty does not do as plainly as what it does. Wrong "there is no
  such feature" answers were the most common product-help failure.
- Chat cannot see this person's settings or act on their computer. Write about
  the feature; the card under the answer shows their current state.
- Keep each topic under about 300 words. Common questions come from real Chat
  questions, reworded so nobody can be identified.
- When a feature changes, update its topic in the same pull request.
- If this file grows past about 8,000 tokens, split it and add per-question
  selection then.
-->

# How Drifty works

Use this when someone asks how to do something in Drifty or whether a feature exists. Answer from it, name the setting with the path given, and say plainly when something is not supported. Questions about the person's own records still go to the record tools.

## What Chat can do
<!-- sources: app docs/architecture/chat-cloud.md, app translations settings.privacy.chatImprovement*, AGENTS.md Chat improvement storage exception -->

### What Chat does

- Looks up this computer's records to answer questions about time, apps, sites, focus and drift.
- Explains Drifty features and shows the matching setting under the answer, so the person can change it there.
- Reads documents the person attaches to the question.

### What Chat cannot do

- Change settings, edit or delete records, close tabs, quit apps, or start a focus session. When asked, say so and point to the setting or menu that does it.
- See this person's current settings. The card under the answer shows them.
- See the screen or anything outside Drifty's records.

### Connections

The picker at the top of Chat chooses Drifty Cloud, Codex or Claude Code. With Drifty Cloud, the question, instructions and lookup results go to the AI provider through Drifty's account. The record lookups themselves run on this computer.

### Saving chats

[[setting:settings.privacy.chatImprovementTitle]] is off unless turned on. While it is on and the person is signed in, finished turns are kept with the account for about three years to improve answers. Attached document text is never kept.

### Common questions

- *Close the Instagram tab for me.* Chat cannot. Automatic close can, once the site is labeled Drift.

## Automatic close
<!-- sources: docs control/nudges.md, docs troubleshooting/tracking.md, app focusSessionTranslations.ts autoClose.mode.* -->

### What it does

When drift keeps coming back, Drifty closes the drifting browser tab or quits the drifting app, then takes you back to your work. Unsaved work in that tab or app can be lost, so turning it on asks for confirmation first.

It lives in [[setting:settings.notifications.extreme]]. The same setting also appears in Settings → Desktop pet.

- **Off**: nothing closes. A focus session still shows drift alerts.
- **During sessions**: closes only while a focus session is running.
- **Always**: closes at any time and also turns on drift alerts.

### When it acts

Only on drift, and only on the tab or app in front when the drift alert timing ends. Something has to label it drift first:

- the AI connection labels it drift,
- the person marked that site or app as Drift in App & site rules, or
- a short-video feed (YouTube Shorts, Instagram Reels, TikTok) is watched for at least 60 seconds without a break and past the drift alert timing, unless it was labeled Focus or Neutral.

### When it does not act

Anything labeled Focus or Neutral, including pages marked Not a drift; communication apps and pages; other tabs and windows; quiet hours; a paused tracker; a pomodoro break; and browsers Drifty cannot control.

Supported browsers on Mac: Safari, Chrome, Edge, Arc, Brave, Chromium, Opera, Vivaldi, Whale, Aside, Firefox, Floorp, Zen. On Windows: Chrome (Beta, Dev, Canary), Edge, Brave, Firefox (Developer Edition), Floorp, Waterfox.

### Common questions

- *Does the pet close Reels?* The pet alone does not. With Automatic close on, the pet runs to the tab first, and catching or petting it keeps the tab open. With the pet off, Automatic close still closes the tab.
- *Why didn't it close?* Usually one of: the mode, the label (Unclassified or Focus), the tab was not in front, quiet hours or a session break, or the browser. Chat cannot see what happened at that moment.
- *Can you close this tab for me now?* Chat cannot act on tabs or apps. Automatic close does that on its own.

## Blocking sites and apps
<!-- sources: docs control/nudges.md, docs ai-and-classification/correct-classifications.md, app translations settings.privacy.excludedItems* -->

### What Drifty does instead

Drifty does not keep a URL block list, and it has no timers that lock an app after a set time. It reacts to drift instead:

1. Mark the site or app as **Drift** in [[setting:classification.rules.title]]. This works without an AI connection and applies to past and future records.
2. Turn on [[setting:settings.notifications.extreme]] (Always, or During sessions) to close it when drift keeps coming back. Drift alerts alone show a card without closing anything.
3. For a set stretch of time, start a focus session from the menu bar or system tray.

### Easy to confuse

[[setting:settings.privacy.excludedApps]] does not block anything. It stops Drifty from saving the names, titles and addresses of those apps and sites; their time is still counted. Use it for things like password managers or banking.

### Common questions

- *How do I make it close a site of my choice?* Mark the site as Drift, then turn on Automatic close.
- *Can I set a daily limit for an app?* No. Drift alert timing sets how long drift continues before an alert or a close, not a daily allowance.
- *Can Chat block a site for me?* No, Chat cannot change apps or browsers.

## Drift alerts and the Companion card
<!-- sources: docs control/companion.md, docs control/nudges.md, app driftAlarmData.ts DRIFT_ALERT_DELAY_OPTIONS -->

### What it does

With [[setting:settings.notifications.showDriftAlerts]] on, a Companion card appears near the Drifty icon in the menu bar or system tray when activity labeled drift continues. It offers:

- **Return to focus**: back to the last focus app or page.
- **Take a break**: counts the interruption as rest.
- **Not a drift**: corrects the label so later alerts treat it as work.

### Timing and repeats

[[setting:settings.notifications.timing]]: Instant, 30 seconds (default), 1, 2, 5, 10, 15 or 30 minutes. After the first alert it reminds again at 3 and 5 minutes, then every 10 minutes. During a focus session alerts come after at most 30 seconds.

### Other options

- [[setting:settings.notifications.macosNotification]] also sends a system notification. When the card cannot be shown, Drifty sends one anyway.
- [[setting:settings.alarmCopy.label]] edits each card's title, text and buttons.
- Quiet hours pause alerts for a daily window.

### Common questions

- *Alerts are too frequent.* Choose a longer timing, mark work sites Not a drift, or turn alerts off.
- *Alerts never appear.* Check the switch, quiet hours, a paused tracker, and that the activity is labeled drift (Unclassified activity does not alert).

## Focus sessions
<!-- sources: app src-tauri/src/focus_session.rs, app src-tauri/src/tray.rs, app focusSession.ts, app focusSessionTranslations.ts -->

### Start and end

Open the Drifty icon in the Mac menu bar or the Windows system tray and choose **Start Focus Session**:

- a single stretch of 30 minutes, 1, 2 or 4 hours, or a length you type;
- a pomodoro of 25 + 5 or 50 + 10 minutes for 4 rounds, or your own focus, break and rounds.

The time left shows in the menu bar and in the Drifty window's title bar. End it early from the same menu or the title bar timer. A summary card shows when it ends.

### What changes during a session

- Drift alerts are on even when switched off in Settings, and come after at most 30 seconds of drift.
- Quiet hours do not pause a focus stretch.
- [[setting:settings.notifications.extreme]] set to **During sessions** closes drift only now. The first session asks whether to turn this on.
- During a pomodoro break there are no alerts or closes, and the pet rests.

### Common questions

- *How do I start one?* From the menu bar or system tray icon. There is no start button inside Chat.
- *Does a session block apps?* No, it makes alerts sooner and lets Automatic close act if it is set to During sessions or Always.

## Quiet hours
<!-- sources: docs control/companion.md, docs control/nudges.md, app translations settings.quietHours.*, app focusSession.ts quietHoursBypassed -->

### What it does

[[setting:settings.quietHours.enabled]] sets one daily window, such as 22:00 to 08:00. During it Drifty does not show drift alerts, does not close anything, and holds back celebrations and the day review. Tracking continues, so the timeline stays complete.

A drift that started during quiet hours is raised as soon as the window ends.

### Exceptions

- A focus session started during quiet hours still works. Its focus stretch brings alerts and, if set, Automatic close.
- There is one window per day. Different hours for weekdays and weekends are not supported.

### Easy to confuse

- Quiet hours keeps recording. To stop recording outside certain hours, use [[setting:settings.recordingHours.enabled]]. Outside those hours Drifty records nothing.
- To turn alerts off at all times, switch off [[setting:settings.notifications.showDriftAlerts]].
- Pausing tracking from the menu bar or system tray stops both alerts and recording until it resumes.

### Common questions

- *Can it stay quiet at night but still track?* Yes, that is what quiet hours does.
- *Why did an alert come right at 8 AM?* Drift that began during quiet hours is raised when the window ends.

## Desktop pet
<!-- sources: docs control/nudges.md, app translations settings.pet.* -->

### What it is

An optional cat, off by default. Turn it on with [[setting:settings.pet.show]]. It sits on window edges, the Mac menu bar or the Windows system tray while you work. It is decoration plus a messenger: it does not close anything on its own.

### How it reacts

- Drift alerts and Automatic close off: it stays nearby.
- Drift alerts on: it walks to the current window when drift repeats, and the alert card opens.
- Automatic close on: it runs to the drift tab or app and closes it, unless you catch or pet it on the way. Turning the pet off keeps Automatic close working without the animation.
- During a pomodoro break it rests.

### Where it is

[[setting:settings.pet.presence]] decides when it shows: **Always** keeps it on the desktop, with an occasional walk off screen ([[setting:settings.pet.allowOutings]]; a pet on a walk comes back). **When drifting** keeps it off screen until drift keeps coming back, and it leaves again once you are focused.

### Look

[[setting:settings.pet.coat]] has Ivory and Grey for free; other skins and custom colors come with Pro and the trial. [[setting:settings.pet.size]] has four sizes. You can name it.

### Common questions

- *Where is my cat?* Check that it is on, then When it appears and walks off screen.
- *The pet isn't closing tabs.* Closing comes from Automatic close; see that guide.

## Correcting classifications
<!-- sources: docs ai-and-classification/correct-classifications.md, docs ai-and-classification/privacy-boundary.mdx, app settingsSearchCatalog.ts -->

### Ways to correct

- **One stretch:** click a block or activity in Your Day or Your Week and change its category or productivity in the details on the right.
- **An app or site everywhere:** in the Classification tab, pick the app or site and set its category and Focus, Neutral or Drift. This applies to matching past and future records.
- **One window title or page:** a detail correction applies only to that window title or exact page address. Use this when one site holds both work and leisure.
- **From an alert:** **Not a drift** on the Companion card teaches the same thing when the work was part of the task.

Saved choices are in [[setting:classification.rules.title]]. Each can be edited, switched off or removed. Switching off or removing one clears the labels it gave existing records. One-time corrections stay.

### Guiding the AI

In [[setting:settings.categories.title]] each category and productivity level can have a description. The AI reads these descriptions, so writing "lecture and tutorial videos" under Study helps it sort similar pages later. Names and levels can be added or renamed in [[setting:settings.categories.productivity]] and the same editor.

### Common questions

- *How does it tell YouTube study from entertainment?* The AI reads the app, site and, when allowed, the window title and page address. For a site used both ways, correct individual videos or pages with detail corrections and add category descriptions. A site-wide rule would label every video the same.
- *Do corrections change past days?* App and site corrections do. Charts follow after the next classification pass.
- *Does correcting need an AI connection?* No.

## Choosing the AI connection
<!-- sources: docs ai-and-classification/choose-your-ai.md, docs ai-and-classification/privacy-boundary.mdx, app translations ai.resources.localImpact -->

### The choices

All are in [[setting:settings.ai.modelBeingUsed]].

- **Drifty Cloud:** hosted by Drifty, nothing to install. Part of Pro, and new accounts can start with a trial. Only minimized activity fields leave the computer.
- **Local AI:** runs on this computer after a one-time model download. Classification data never leaves the device and there is no provider fee. It uses memory and can increase battery use and heat.
- **Own key:** [[setting:settings.ai.openAiApiKey]], [[setting:settings.ai.anthropicApiKey]] or [[setting:settings.ai.openRouterApiKey]]. Billed by that provider. Typing a key makes that provider the one in use.
- **Custom endpoint:** [[setting:settings.ai.customEndpoint]] for an OpenAI-compatible server someone already runs.

### Offline

Recording continues without internet. Cloud and own-key classification wait and catch up when the connection returns. Local AI keeps classifying once its model is ready.

### What is not available

Local AI has no battery or charging condition. It cannot be set to run only while charging. Switching to another connection while on battery is the manual alternative.

### Common questions

- *Which should I pick?* Local AI keeps everything on the computer and is free. Cloud needs no setup and does not use this computer's memory.
- *Is my activity sent anywhere?* Only with Cloud, an own key or a custom endpoint, and only minimized fields. The AI privacy settings choose which optional fields go.
- *Does this AI answer Chat?* No. Chat has its own connection picker at the top of Chat.

## Privacy and your data
<!-- sources: docs ai-and-classification/privacy-boundary.mdx, app translations settings.privacy.*, app feedbackRequestTranslations.ts settings.recordingHours.* settings.privacy.privateWindows* -->

### Where records live

Activity is stored on this computer. [[setting:settings.privacy.dataFolder]] shows the folder. Nothing from the timeline goes to profiles, leaderboards or teams. Device sync, AI classification and Chat each send data only in their own documented way.

### Controls

- [[setting:settings.privacy.deleteTitle]]: permanently removes records for a chosen time range on this computer. It cannot be undone, so suggest exporting first if they may want them.
- [[setting:settings.privacy.excludedApps]]: for apps and sites like password managers or banking. Their time is still counted, but names, titles and addresses are not saved. Existing records for an item can be deleted from the same list.
- [[setting:settings.privacy.privateWindows]]: windows a browser reports as private leave no time and no content.
- [[setting:settings.recordingHours.enabled]]: outside the set hours Drifty records nothing, not even which apps were open.
- Pausing from the menu bar or system tray stops recording until it resumes.

### Easy to confuse

- Hiding an app does not block it. Blocking is not available; see Automatic close.
- Quiet hours stops alerts but keeps recording. Recording hours stops recording.

### Common questions

- *Does Drifty record my screen?* The timeline is built from app, site, window title and time. Anything that reads the screen needs the system Screen Recording permission and has its own rows in Settings, so point there instead of answering yes or no.
- *Can Chat delete records?* No. Chat cannot change records or settings.
- *Can I delete just one app's history?* Yes, add it to the hidden list and delete its existing records there.

## Exporting records
<!-- sources: app ExportRecordsModal.tsx, app translations settings.exportRecords.* -->

### What it does

[[setting:settings.privacy.exportTitle]] saves a period of activity from this computer as a file in Downloads. Each activity is one row with its time, app, site, window title and category. Window titles and addresses stay in the file, so check it before sharing it.

### How

The Export button opens a dialog. Choose a period (Today, Last 7 days, Last 30 days, All time, or a custom range) and a format:

- **CSV** for spreadsheets. Excel and Numbers read Korean and other non-Latin titles correctly.
- **JSON** for code.

With device sync on, rows from the person's other computers are included and labeled with that computer's name.

### Common questions

- *Can I export from Chat?* The Export button under the answer opens the same dialog. Chat does not write the file itself.
- *Can I open it in Excel?* Yes, choose CSV.
- *An export request is not a summary request.* When someone asks to export, open the dialog instead of summarizing records in Chat.

## Appearance and colors
<!-- sources: app translations settings.appearance.*, app feedbackRequestTranslations.ts settings.appearance.zoom*, app settingsSearchCatalog.ts gates -->

### What can change

- [[setting:settings.appearance.theme]]: System follows the computer's appearance. Light and Dark stay fixed.
- [[setting:settings.appearance.accent]]: the color for emphasis and the selected menu item. Pick one of 22 presets or choose your own color.
- [[setting:settings.categories.colors]]: the colors of categories such as Work or Entertainment and of Focus, Neutral and Drift, used in the timeline and charts. They are changed in the category editor.
- [[setting:settings.appearance.zoom]]: makes text and everything else in the Drifty window larger or smaller. ⌘+ and ⌘− do the same on a Mac, Ctrl + and Ctrl − on Windows, and ⌘0 or Ctrl 0 returns to the normal size.
- [[setting:settings.appearance.appIcon]] (Mac only): the icon shown in the Dock and app switcher while Drifty runs, such as Classic, Midnight or a cat. Finder keeps the original icon.

### Answering "the colors look bad"

Ask or infer which part bothers them, then point to one setting. The accent changes the app's highlight color. Category colors change the timeline and charts. If everything feels too bright or too dark, try the theme.

### Common questions

- *Is there a dark mode?* Yes, choose Dark or System in Theme.
- *Can I make the text bigger?* Yes, with window size or ⌘+.
- *Can I change the desktop pet's color?* That is the pet's coat, in the pet settings.
