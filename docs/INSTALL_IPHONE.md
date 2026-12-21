# Install FoodWatch on your iPhone (free, from Windows)

FoodWatch runs on the phone as a real installed app, not inside Expo Go.
No Mac and no paid Apple Developer account are needed.

## How it fits together

1. **GitHub builds the app.** Every merge into `develop` runs
   `.github/workflows/ios-build.yml` on a free GitHub macOS machine (free because
   the repo is public). Xcode builds it *unsigned* and CI packs it as `FoodWatch.ipa`.
   With PR 32 (Apple Health, not merged yet), CI also signs it *ad hoc* (no Apple
   account or certificate) only to embed the Apple Health entitlement. That signature
   alone does not let it run on an iPhone.
2. **One fixed download link** always has the newest develop build:
   https://github.com/Slay-MIT/FoodWatch/releases/download/develop-latest/FoodWatch.ipa
   (Bookmark it in Safari on the phone.)
3. **Your free Apple ID signs it.** An iPhone only opens apps signed with an Apple
   certificate. A free Apple ID gets a personal certificate that lasts **7 days**
   and works only on your own devices. SideStore (on the phone) or Sideloadly
   (on the PC) asks Apple for it and signs the app. This final signature replaces
   CI's; the tool copies the entitlements over, and some tools may drop them
   (see Apple Health below).

The build is a **Release** build: all JavaScript is bundled inside, so the app
runs on its own with no PC or Metro server.

## Option A: SideStore, no cable after setup

SideStore is a free, open-source app that signs and refreshes apps on the
iPhone itself. You need the PC only once, to install it.

**One-time setup**
1. On Windows, install **iTunes** from apple.com (the website installer, not the
   Microsoft Store app; it brings the iPhone drivers) and **iCloud for Windows**,
   which Apple now offers only through the Microsoft Store.
2. On the iPhone, install **LocalDevVPN** from the App Store. SideStore uses it to
   talk to the phone's own signing service, so it can work without a computer.
3. Download **iloader** for Windows (https://github.com/nab138/iloader, see its
   wiki), plug the phone in by USB, sign in with your Apple ID, and let it
   install SideStore and its pairing file.
4. On the iPhone: **Settings > Privacy & Security > Developer Mode** on, then
   **Settings > General > VPN & Device Management**, tap your Apple ID, **Trust**.

**Install or update FoodWatch**
1. In Safari on the phone, open the download link above. Safari saves
   `FoodWatch.ipa` to Files > Downloads.
2. Turn on LocalDevVPN, open SideStore, go to **My Apps**, tap **+**, and pick
   `FoodWatch.ipa`.
3. Updating is the same steps with the newer file. Your food log is kept.

**Every 7 days:** with LocalDevVPN on, SideStore refreshes apps in the
background, or tap **Refresh All** in My Apps. If you miss it, the app just
won't open until you refresh; data stays.

## Option B: Sideloadly on the PC (the setup this project uses)

1. Install iTunes (apple.com website installer), iCloud for Windows (Microsoft Store,
   the only place Apple offers it now) and **Sideloadly** (https://sideloadly.io).
   Sideloadly's site still asks for a non-Store iCloud; if it can't sign in with your
   Apple ID, that's the first thing to check.
2. Download the `.ipa` from the link above on the PC.
3. Plug in and unlock the phone, tap **Trust**. In Sideloadly drag in the `.ipa`,
   type your Apple ID, click **Start**, and enter the 2-factor code.
4. On the phone: turn on Developer Mode and trust your Apple ID (as above).
5. Every 7 days, run it again with the same Apple ID. After the first USB
   install you can enable Wi-Fi sync so the cable isn't needed, but the PC must
   be on and on the same Wi-Fi.

## Apple Health (PR 32, not merged yet)

Apple allows HealthKit with a free Apple ID, and the PR 32 build carries the permission,
but some sideloaders drop it when they re-sign (SideStore is reported to). If turning
it on in Settings > Apple Health says this install wasn't given Apple Health access,
that is what happened; everything else keeps working. Try Sideloadly first. This hasn't
been checked on a device yet; PR 32 adds a checklist for it.

## Limits of a free Apple ID

- At most 3 sideloaded apps at once (SideStore itself counts as one).
- At most 10 new app IDs per 7 days.
- Always sign with the **same Apple ID**, or the phone sees a different app and
  the food log starts empty.
- **Apple Health (Settings > Apple Health) may not work.** Apple allows HealthKit
  for free accounts, and the `.ipa` carries the permission, but some sideloaders
  drop it when they re-sign (SideStore is reported to). If turning it on shows
  "This install of FoodWatch wasn't given Apple Health access", that's what
  happened; everything else keeps working. Sideloadly is the one to try first.
  Device checks: `APPLE_HEALTH_CHECKLIST.md`.

## If something goes wrong

- **"App ID not available" / bundle ID taken**: in Sideloadly's Advanced options
  (or SideStore's settings) use a unique bundle ID like `com.<yourname>.foodwatch`,
  and keep using that same one.
- **Phone not detected on Windows**: reinstall the website iTunes, reboot, open
  iTunes with the phone plugged in, retry.
- **SideStore refresh fails**: make sure LocalDevVPN is connected first; if it
  still fails, reinstall the pairing file with iloader.
- **Need a build from a branch other than develop**: GitHub Actions > iOS build >
  Run workflow (the button appears once the workflow is also on `main`, the
  default branch), then download the `FoodWatch-ipa-…` artifact (zip) from the run.

## Cost

Zero while the repo is public: standard GitHub runners (macOS included), Release
downloads and artifacts are all free. Docs-only changes don't trigger a build,
and a newer merge cancels an older build. If the repo ever goes private, macOS
minutes count 10x against the 2,000 free minutes a month (about 8 to 10 builds)
and the Release link would need a login, so switch to manual builds first.
