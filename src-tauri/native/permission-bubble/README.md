# Permission bubble (AltTab's permission guide)

On macOS 27.3 and later, adding Drifty to System & App Protection Override takes several
sheets that an app cannot open or fill in. Mac release builds bundle
`permission-guide/drifty-permission-bubble`, a small AppKit helper that opens the permission
list and shows one bubble beside the control to use, following the person from sheet to
sheet. `src-tauri/src/commands/permission_guide.rs` starts it for Accessibility on 27.3 and
later. Older macOS versions and Screen Recording keep `../permission-guide`; without this
helper Drifty falls back to that one, then to opening System Settings.

## License

This directory is a separate program under GPL-3.0-only (`LICENSE`), because it contains
[AltTab](https://github.com/lwouis/alt-tab-macos) code. Drifty starts it as its own process
and exchanges only arguments, stdin end-of-file and an exit code with it. Keep it that way:
do not link it into the app or the MIT helper. Builds that ship the binary must keep this
source available; the app ships the notice as
`apps/desktop/public/third-party/AltTab-permission-guide-NOTICE.txt`.

## Contents

- `Sources/DriftyPermissionBubble/AltTab/`: five files copied from AltTab 11.12.0 (commit
  `88e404ca37221a95e5f673a865eed5a96dd0df40`), `src/secondary-windows/permission-window/`.
  `PermissionFlow.swift` and `PermissionReviewExample.swift` are unchanged. The Drifty
  changes in the other three:
  - AltTab needs access to all apps. Drifty works with chosen apps too, so the scope step
    explains both buttons, the chosen-apps step explains Always and Done, and any grant ends
    the guide once the person is back on the list.
  - Someone who already allowed some apps (`--widen`) sees how to add more apps or remove the
    limit, instead of only the latter.
  - The first step points at the first row of the app list and names the plus in its text.
    Upstream points at the plus where it sits under an empty list; each app beyond the first
    moves it down.
  - Coming back to the list from the picker or the chosen-apps editor without access shows a
    second text: use ⓘ if Drifty is already listed, otherwise the plus. macOS keeps an entry
    with no apps when someone clicks Done without adding one, and the plus no longer offers it.
  - The icon and app name are Drifty's.
- `Seams.swift`: Drifty's answers for the AltTab app types those files use. It polls the
  public window list instead of AltTab's private WindowServer events.
- `GuideText.swift`: the text in Drifty's eight languages. System Settings' own button names
  are read from macOS at run time.
- `main.swift`: the helper.

## Helper contract

```text
drifty-permission-bubble --app <path/to/Drifty.app> [--locale <tag>] [--widen]
```

The helper runs without a Dock icon. It exits when the person is back on the list with access
granted, when System Settings leaves that page or closes, when its stdin reaches end-of-file
(Drifty stopped it or exited), or after 15 minutes. Exit 64 means bad arguments, 69 a macOS
older than 27.3. It never prompts for a permission, clicks, or reads window contents; macOS
answers its own access check for Drifty because Drifty starts it. Drifty requests the
permission first, which lists Drifty under Recently Requested in the plus menu.

## Build and check

`npm run build:screen-context-release` builds it with SwiftPM next to `../permission-guide`;
release packaging signs it. A local build without packaging:

```bash
xcrun swift build -c release --package-path src-tauri/native/permission-bubble --scratch-path /tmp/permission-bubble-build
```

The bubble recognizes each step from the size and order of System Settings windows, so check
it on every macOS update: all apps, chosen apps, `--widen` with both choices, a list with
several apps, Cancel, and Done without adding an app. If a step is not recognized the bubble hides and System Settings
stays usable.
