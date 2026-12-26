<div align="center">

<img src="docs/logo.png" width="128" alt="Nectar logo" />

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-dark.png" />
  <img src="docs/wordmark-light.png" height="44" alt="Nectar" />
</picture>

<p><strong>A notch and a dock for Windows and Linux.<br />Physics-animated, reactive, and built to replace your taskbar.</strong></p>

[![Latest release](https://shieldcn.dev/badge/release-v2.0.0.svg?logo=lu:Tag)](https://github.com/sonder-studio/Nectar/releases/latest)
[![Downloads](https://badges.kua8.lol/downloads.svg)](https://github.com/sonder-studio/Nectar/releases)
[![License](https://shieldcn.dev/github/license/sonder-studio/Nectar.svg?logo=lu:Scale)](LICENSE)
[![Platform](https://shieldcn.dev/badge/platform-Windows%20%7C%20Linux.svg?logo=lu:Monitor)](#install)

**Windows**: ready to download &nbsp;·&nbsp; **Linux (X11)**: experimental, [build it yourself](docs/linux.md#build-from-source)

<a href="https://github.com/sonder-studio/Nectar/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/buttons/download-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/buttons/download-light.webp" /><img src="docs/buttons/download-dark.webp" width="127" height="40" alt="Download" /></picture></a> <a href="https://nectar.kua8.lol"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/buttons/website-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/buttons/website-light.webp" /><img src="docs/buttons/website-dark.webp" width="114" height="40" alt="Website" /></picture></a> <a href="https://github.com/sponsors/kua8"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/buttons/sponsor-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/buttons/sponsor-light.webp" /><img src="docs/buttons/sponsor-dark.webp" width="116" height="40" alt="Sponsor" /></picture></a>

[Features](#features) &nbsp;·&nbsp; [Install](#install) &nbsp;·&nbsp; [Settings](SETTINGS.md) &nbsp;·&nbsp; [Report a bug](https://github.com/sonder-studio/Nectar/issues/new/choose)

<br />

<img src="docs/screenshots/desktop-150.webp" width="860" alt="Nectar's notch and dock on a Windows desktop" />

<br /><br />

<a href="https://nectar.kua8.lol/#trailer">
  <img src="docs/trailer-preview.svg" width="860" alt="Watch Nectar in action — 40-second trailer" />
</a>

[**▶ Watch Nectar in action**](https://nectar.kua8.lol/#trailer) · 40 seconds

</div>

<br />

> **Disclaimer:** I'm a solo dev and I really DID NOT expect this sudden traction for Nectar. I really appreciate the recent support, and I'm trying my best to release fixes as quickly as possible to keep you all happy. But fixing one issue often causes another one. So moving forward I'll do weekly releases with stable builds, plus a pre-release for smaller fixes, and a toggle to decide which version of Nectar you run. This gives me time to search through all the bugs, find the most critical ones, and also have a private life. Thank you for understanding.

> **Antivirus warnings:** Some antivirus programs (Windows, Avast, Kaspersky) have marked Nectar's exe as a trojan or malware. This happens because Nectar isn't code-signed, and code signing certificates are pretty pricey. I sent Nectar to Kaspersky: they confirmed it was a false detection and fixed it, but they turned down my request to join their [Allowlist program](https://www.kaspersky.com/partners/allowlist-program) and gave no reason. So a new build can still get flagged. If yours does, please open an issue and report the file as a false positive to your antivirus vendor (for Kaspersky, newvirus@kaspersky.com). Nectar is open source: anyone can read the code line by line and compile it themselves. I make no money from this project and there is no telemetry or tracking in it. There's a saying, "if it's free, you're the product", and that isn't the case here. I purely enjoy making small projects on the side.
>
> **Code signing:** I won't be signing Nectar any time soon. A certificate costs a lot, and I'll only get one if donations cover it. If you'd like to help, I'd appreciate any donations through the Buy Me a Coffee link at the bottom of this README or in the side panel. They go towards the signing certificate. If 15 people sent a dollar a month, it would help a lot.

## Features

| What you get | How |
| --- | --- |
| **A notch that does things** | Music, a Control Center you arrange yourself, status, a calendar and a file shelf in one spring-animated island. |
| **A dock that replaces your taskbar** | Mirrors your real taskbar, same pinned apps and order, and can keep following it while holding extra pins of its own. Real icons and names, a dot on apps that want your attention, and on several monitors each dock can list only its own apps. |
| **Its own Start menu** | Opens with the Windows key, in three styles: a familiar menu that grows out of the dock, a full screen list with a live view of your open windows, or a small search bar with quick commands. Or keep the one from Windows. |
| **Native where it counts** | The tray opens the real Windows flyout, and Quit ends an app like Task Manager's End task. |
| **Out of your way** | Fixed, Smart or Peek modes, and both stay hidden over fullscreen games, with a game mode that also removes the input hooks. |
| **Made for your setup** | Every monitor, one monitor, or a specific one. Solid, glass or Material You styles with your own accent color, and an optional winter theme. English, Turkish, German, Spanish, French, Polish, Arabic and Simplified Chinese. Every option lives in a plain `settings.json`. |
| **Light on the system** | Audio capture, cursor tracking and thumbnail work pause themselves when nothing needs them. |

<div align="center">
<table>
  <tr>
    <td align="center"><img src="docs/screenshots/island.webp" width="420" alt="The Nectar notch" /></td>
    <td align="center"><img src="docs/screenshots/dock.webp" width="420" alt="The Nectar dock" /></td>
  </tr>
  <tr>
    <td align="center"><sub>The notch</sub></td>
    <td align="center"><sub>The dock</sub></td>
  </tr>
</table>
</div>

## Documentation

Full documentation is at **[nectar.kua8.lol/docs](https://nectar.kua8.lol/docs)**: every feature, every setting, shortcuts, troubleshooting and how to connect your own AI agent. The settings list is also in [SETTINGS.md](SETTINGS.md).

## Install

1. Download the installer from the [latest release](https://github.com/sonder-studio/Nectar/releases/latest).
2. Choose **Just me** or **All users**. An all-users install asks for administrator permission once.
3. Nectar starts with a short splash, then the notch and dock appear together.

Nectar updates itself: a green dot on the notch means an update is ready, and **Auto Update** in **Settings › About** installs it for you. Turn on **Get pre-releases** there to receive early builds before the weekly release. **Uninstall** from Windows Settings › Apps or from **Settings › About**, either puts your taskbar back.

<details>
<summary>Verify your download</summary>

<br />

Only download Nectar from the [releases page](https://github.com/sonder-studio/Nectar/releases) of this repository. Each release has a `SHA256SUMS.txt`. Compare the output of this command with the matching line:

```powershell
Get-FileHash .\Nectar-Setup-<version>.exe -Algorithm SHA256
```

</details>

### Linux

Nectar also runs on X11 desktops such as Cinnamon (Linux Mint), MATE, Xfce and GNOME on Xorg. There's no Linux download yet, so you build it yourself. See [docs/linux.md](docs/linux.md) for what's supported, the tools it uses and how to build it.

## Usage

**Notch panels.** Scroll or swipe on the notch to change panel. Settings > Notch can open it on a click instead of on hover, move it left or right, and set a shortcut that opens it and switches panels.

| Panel | What it does |
| --- | --- |
| **Music** | Album art, track info, playback controls, a visualizer, a switch between several playing apps, and a click on the song title to open the player. |
| **Control Center** | Wi-Fi (with sign-in for networks that need a login page), Bluetooth, Do Not Disturb, Night light, volume and brightness, and a volume slider and mute button for each app. Drag tiles, buttons and sliders into your own layout. |
| **Status** | Battery (hidden on desktops without one), the battery of connected Bluetooth devices, weather with a five day forecast, system use and the keyboard language, in a layout you choose. |
| **Calendar** | Day, week, month and agenda views, your own events and a to-do list, a countdown timer with presets, a stopwatch, an optional Pomodoro timer, and calendar links or several CalDAV accounts. |
| **Shelf** | Drop files or text on the notch and drag them out later. |

**Notch menu.** Right-click the notch for settings, the calendar, visibility modes, restart and quit.

**Start menu.** Pick a style in Settings > Dock > Buttons and previews. In the search bar style you can also type commands such as `timer 10`, `volume 30` or `night light on`. If Nectar isn't running or doesn't answer, the Windows Start menu opens as usual.

**Themes.** Solid, frosted, liquid glass and Material You, plus a winter and a New Year theme. On December 31 the notch counts down to midnight on your own clock, with fireworks.

**Notch pop-ups.** Optionally, the notch can show the new song when the track changes and say when an audio device connects or disconnects.

**AI agents.** Turn on Settings > Notch > AI agents and the notch shows what an agent is doing, with a mascot and Allow or Deny buttons. Claude Code works out of the box. To connect your own tool, see the [agent guide](docs/agents.md).

**Visibility modes.** The notch and the dock each have their own.

| Mode | Behavior |
| --- | --- |
| **Fixed** | Always visible. The dock reserves screen space like a normal taskbar. |
| **Smart** | Hides when another window overlaps it and reveals on hover. |
| **Peek** | Hidden until the cursor reaches the screen edge, or a media event arrives. |

In Smart and Peek both stay hidden, and click-through, while a fullscreen app is in front.

**Multiple monitors.** Under **Show On**, pick **Primary Monitor** (the default), **All Monitors** or a **Specific Monitor** for the dock and the notch separately. Each extra monitor gets its own windows, so **All Monitors** uses more memory than a single display.

## Troubleshooting

<details>
<summary><b>The dock shows over my game</b></summary>

<br />

Nectar hides the dock and notch over a fullscreen window that covers the whole monitor, in Smart and Peek. Fixed mode stays visible by design. If something still appears, open an issue with the game and its display mode (fullscreen, borderless or windowed).

</details>

<details>
<summary><b>The Windows taskbar did not come back</b></summary>

<br />

Start Nectar again, it restores the taskbar on launch even after a crash. Uninstalling from Windows Settings › Apps or from **Settings › About** brings it back too.

</details>

<details>
<summary><b>Nectar uses a lot of memory</b></summary>

<br />

Every window runs in its own WebView2 process, so each monitor adds a notch and a dock. Set **Show On** to one monitor to cut it down.

</details>

<details>
<summary><b>Brightness does not change on my external monitor</b></summary>

<br />

External monitors are controlled over DDC/CI. Turn DDC/CI on in the monitor's own menu, and connect it directly if you use a dock or adapter, since some do not pass it on.

</details>

<details>
<summary><b>Something else is broken</b></summary>

<br />

Open **Settings › Diagnostics › Copy Diagnostics** and paste the result into a [bug report](https://github.com/sonder-studio/Nectar/issues/new/choose). It includes your versions, monitors and recent log.

</details>

## Build from source

You need [Rust](https://rustup.rs/) and [Bun](https://bun.sh/). On Linux also install the WebKitGTK build packages listed in [docs/linux.md](docs/linux.md#build-from-source).

```bash
git clone https://github.com/sonder-studio/Nectar.git
cd Nectar
bun install
bun run tauri dev
```

`bun run tauri build` makes a release build. Before a pull request, read [CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

These are ideas under consideration, not promises. Requests come from [issues](https://github.com/sonder-studio/Nectar/issues) and [Discussions](https://github.com/sonder-studio/Nectar/discussions).

**Next**
- [ ] Code signing for the installer and exe (only when donations cover the certificate)
- [ ] Connect a paired Bluetooth device from the notch
- [ ] Lower memory use on several monitors, with Settings loaded on demand
- [ ] A quick-ask box in the notch that runs a command you set up yourself

**Done recently**
- [x] Nectar's own Start menu in three styles, and the battery of connected Bluetooth devices in the notch
- [x] A New Year countdown and theme, a five day forecast, night light, tray programs in the notch, a notch menu and separate pins per monitor
- [x] A Pomodoro tab, notch pop-ups, several CalDAV accounts, dock pins alongside the taskbar's and the dock's quick actions menu
- [x] A winter theme, following the taskbar's pins, per-monitor app lists and a fix for the dock flickering on hover
- [x] Notch options (open on click, position, panel shortcut), separate dock icons per browser profile, a game mode and a mute button per app
- [x] A fixed dock that can float over windows, window previews that fit the screen and a Wi-Fi sign-in button
- [x] Your own calendar events and a to-do list in the Calendar window
- [x] Simplified Chinese, and fixes for stale app paths and the hidden icons button on non-English Windows
- [x] Floating dock, a notch on/off toggle and a ping widget
- [x] Date in the notch
- [x] Better multi-monitor behavior: fullscreen and maximized windows on another monitor, per-monitor modes
- [x] Polish translation and more translated settings
- [x] Stable and pre-release update channels
- [x] Multiple media sessions, Task Manager in the dock menu, show desktop corner

See the [open issues](https://github.com/sonder-studio/Nectar/issues) for requests and known bugs.

## Built with

[![Tauri](https://img.shields.io/badge/Tauri-24C8D8?style=for-the-badge&logo=tauri&logoColor=white)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-000000?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)

## Support

Nectar is free and open source. If it makes your desktop nicer, starring the repo on GitHub would mean a lot :) You can also support its development.

[![Sponsor](https://img.shields.io/badge/Sponsor-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/kua8)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/kua8)

## Contact

Questions, feedback or anything that does not fit an issue: [contact@kua8.lol](mailto:contact@kua8.lol).

## License

Nectar is open source under the [GPLv3](LICENSE).

## Credits

Nectar began as a fork of [Bloom](https://github.com/SehajveerSingh2005/bloom) by Sehajveer Singh, and the original concept and the codebase it grew from are theirs. Nectar has since been rebuilt and is maintained independently, with its own features, fixes and direction. Thanks to everyone listed on the [contributors page](https://github.com/sonder-studio/Nectar/graphs/contributors).

<br />

<div align="center">

Made with ❤️ by [kua8](https://github.com/kua8) at [Sonder Studio](https://madebysonder.eu)

</div>
