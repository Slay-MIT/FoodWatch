# Install FoodWatch on your iPhone from Windows (free)

FoodWatch runs on the phone as a real installed app, not inside Expo Go.
No Mac and no paid Apple Developer account are needed. Two free pieces do the work:

1. **GitHub Actions builds the app** on a free macOS machine every time something
   is merged into `develop` (workflow: `.github/workflows/ios-build.yml`).
   The result is an *unsigned* app file, `FoodWatch-<commit>.ipa`.
2. **Sideloadly on Windows signs it with your free Apple ID** and installs it on
   your iPhone over USB.

## Why it works this way

- iPhone apps can only be compiled with Xcode, which only runs on macOS.
  GitHub lends a Mac for free to public repositories, so the build happens there.
- iPhones only run apps signed by Apple-issued certificates. A free Apple ID gets
  a personal certificate that is valid for **7 days** and works only on your own
  devices. Sideloadly asks Apple for that certificate and signs the app with it.
- The build is a **Release** build: the JavaScript is bundled inside the app, so
  it opens on its own with no computer or Metro server running.

## One-time setup on Windows

1. Install **iTunes** and **iCloud** from apple.com (the website versions, *not*
   the Microsoft Store versions; Sideloadly needs the drivers they bring).
   If you already have the Store versions, uninstall them first.
2. Install **Sideloadly** from https://sideloadly.io.
3. Connect the iPhone with a USB cable, unlock it, and tap **Trust** on the phone.

## One-time setup on the iPhone

1. **Settings > Privacy & Security > Developer Mode**: turn it on. The phone restarts
   and asks you to confirm. (The option appears after the first sideload attempt
   if you don't see it yet.)

## Get the latest build

1. Open https://github.com/Slay-MIT/FoodWatch/actions/workflows/ios-build.yml
2. Click the newest green run.
3. Under **Artifacts**, download `FoodWatch-ipa-<number>`. It is a .zip; unzip it
   to get `FoodWatch-<commit>.ipa`. (Artifacts are kept for 14 days.)

To build without merging anything, click **Run workflow** on that page.

## Install with Sideloadly

1. Open Sideloadly. Your iPhone should appear in the **iDevice** box.
2. Drag the `.ipa` file onto the IPA icon.
3. Type your Apple ID email in the **Apple account** box and click **Start**.
4. Enter your Apple ID password when asked (it goes to Apple only), and the
   2-factor code that arrives on your phone.
5. Wait for "Done."
6. On the iPhone: **Settings > General > VPN & Device Management**, tap your
   Apple ID under *Developer App*, and tap **Trust**.
7. Open FoodWatch.

## Every 7 days

The free certificate expires after 7 days and the app stops opening (your data
stays). Plug in the phone and run Sideloadly again with the **same Apple ID**
and the same or a newer `.ipa`. Installing a newer build the same way is also
how you update the app, and it keeps your food log.

Free Apple ID limits: at most 3 sideloaded apps at once, and 10 new app IDs per 7 days.

## If something goes wrong

- **Bundle ID already in use / "App ID not available"**: in Sideloadly open
  *Advanced options*, tick *Change bundle ID*, and use something unique like
  `com.<yourname>.foodwatch`. Keep using that same ID every time, or the phone
  treats it as a different app with an empty log.
- **Phone not detected**: reinstall the website version of iTunes, reboot, open
  iTunes with the phone plugged in, then retry.
- **The build failed on GitHub**: open the failed run; the last Xcode log lines
  are printed in the "Build Release app" step and the full log is attached as an
  artifact. You can also rerun it by hand with the `macos-26` machine.

## Cost

The repository is public, so GitHub's standard runners (macOS included) cost
nothing. Builds skip docs-only and test-only changes, and a newer merge cancels
an older build that is still running. If the repo ever becomes private, macOS
minutes count 10x against the free 2,000 minutes a month (about 8 to 10 builds),
so switch the workflow to manual-only before doing that.
