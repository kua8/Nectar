# Nectar Settings Reference

All settings are stored in `settings.json` in the app config directory (`%APPDATA%/com.kua8.nectar/`, derived from the Tauri app identifier). The file is a flat JSON object with `nectar-` prefixed keys. Nectar watches this file for external changes and applies them in real-time.

## Quick Start

Edit `settings.json` with any text editor while Nectar is running. Changes are applied immediately — no restart required.

```json
{
  "nectar-dock-enabled": "true",
  "nectar-dock-mode": "smart",
  "nectar-theme-mode": "dark",
  "nectar-scale": "1.0"
}
```

## Settings Keys

### Dock

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-dock-enabled` | `"true"` / `"false"` | `"true"` | Show or hide the Nectar Dock (taskbar replacement). |
| `nectar-notch-tray-apps` | `"true"` / `"false"` | `"false"` | The Control Center's System Tray button lists running tray programs in the notch instead of opening the Windows popup. |
| `nectar-notch-pomodoro` | `"true"` / `"false"` | `"false"` | A Pomodoro tab next to the countdown timer. |
| `nectar-notch-track-popup` | `"true"` / `"false"` | `"false"` | Show the song and artist in the closed notch when the track changes. |
| `nectar-notch-device-alerts` | `"true"` / `"false"` | `"false"` | Show in the notch when headphones or speakers connect or disconnect. |
| `nectar-notch-enabled` | `"true"` / `"false"` | `"true"` | Show or hide the notch. The dock and the hotkeys keep working. |
| `nectar-dock-mode` | `"fixed"` / `"smart"` / `"peek"` | `"smart"` | Dock visibility behavior. **fixed** = always visible as AppBar. **smart** = auto-hide when overlapped by another window or a fullscreen app. **peek** = hidden until cursor approaches bottom edge. Smart/peek still reveal on hover and are clickable even over a fullscreen app — only a thin pre-emptive strip right at the screen edge stays click-through, so other apps' own edge-hugging UI (e.g. a Snipping Tool selection) is never intercepted. |
| `nectar-dock-preview-enabled` | `"true"` / `"false"` | `"true"` | Show window thumbnail previews when hovering dock icons. |
| `nectar-dock-hide-delay` | number string (ms) | `"800"` | Smart and peek dock only. How long the dock stays up after the cursor leaves. Options from `800` up to `10800000` (3 h). |
| `nectar-dock-preview-delay` | number string (ms) | `"300"` | How long the cursor rests on a dock icon before its window preview opens. Options `0`, `100`, `200`, `300`, `500`, `800`. Only used while previews are on (`nectar-dock-preview-enabled`). |
| `nectar-dock-attention-enabled` | `"true"` / `"false"` | `"true"` | Show a dot on running apps that want attention: the ones that flash their taskbar button (chat apps on a new message, for example), until you switch to them. When an app puts an unread count in its window title, like `(3) Inbox` or `Telegram (5)`, the dot shows the number. Off in Legacy Mode. |
| `nectar-dock-search-enabled` | `"true"` / `"false"` | `"true"` | Show a search icon next to Start. What it opens is set by `nectar-dock-search-provider`. |
| `nectar-dock-search-provider` | `"windows"` / `"cmdpal"` / `"ptrun"` / `"raycast"` / `"shortcut"` | `"windows"` | What the dock's search icon opens. **windows** = Windows Search (Win+S). **cmdpal** = PowerToys Command Palette and **ptrun** = PowerToys Run, opened the same way as their own hotkey, so they follow your PowerToys settings. **raycast** = presses Raycast's shortcut (`nectar-dock-search-shortcut`, or Alt+Space if empty), since Raycast for Windows can't be opened by another app yet. **shortcut** = presses `nectar-dock-search-shortcut` for any other launcher. If the chosen launcher isn't running, or the shortcut can't be read, Windows Search opens instead and the dock shows why above the search icon. Legacy Mode always uses Windows Search. |
| `nectar-dock-search-shortcut` | string | `""` | Shortcut pressed for `raycast` and `shortcut`, written like `"Alt+Space"` or `"Win+Ctrl+K"`: any of Win, Ctrl, Alt, Shift, then one key (a letter, digit, F1 to F24, Space, Enter, Tab, Esc, arrows, Home, End, PageUp, PageDown, Insert, Delete, Backspace, or one of `` ` - = , . / ; ' [ ] \ ``). |
| `nectar-dock-calendar-enabled` | `"true"` / `"false"` | `"true"` | Show a calendar icon next to the search icon that opens the Calendar window. The Calendar window is also in the dock's Nectar Options menu, the tray menu, and the notch calendar's open button. |
| `nectar-dock-tray-enabled` | `"true"` / `"false"` | `"true"` | Show a ^ button in the dock that opens the hidden tray icons popup. Hidden in Legacy Mode. |
| `nectar-dock-taskview-enabled` | `"true"` / `"false"` | `"false"` | Show a Task View button next to the calendar icon (Win+Tab). Hidden in Legacy Mode. |
| `nectar-dock-show-desktop-corner` | `"true"` / `"false"` | `"false"` | Show a small handle at the right end of the dock that shows the desktop (Win+D) when clicked, and do the same for a click in the very bottom-right corner of the screen (a 6 px square on the dock's monitor, not while a fullscreen app is in front). |
| `nectar-dock-recycle-enabled` | `"true"` / `"false"` | `"false"` | Show the Recycle Bin in the dock. Hidden in Legacy Mode. |
| `nectar-dock-per-monitor-apps` | `"true"` / `"false"` | `"false"` | With the dock on all monitors, each dock lists only the running apps with a window on its monitor, and each monitor keeps its own pinned apps (`pinned_apps.<monitor>.json`; a monitor starts from the shared pins until you change its pins there). |
| `nectar-dock-follow-taskbar` | `"true"` / `"false"` | `"false"` | The dock shows the apps pinned to the Windows taskbar and updates with it, plus anything pinned in the dock (kept in `nectar_pins.json`). The dock's own pin list is kept. |
| `nectar-dock-split-profiles` | `"true"` / `"false"` | `"false"` | Gives each Chrome, Edge or Brave profile its own dock icon, with the profile's badge. |
| `nectar-dock-reserve-space` | `"true"` / `"false"` | `"true"` | Fixed dock only. `true` keeps a strip free so maximized windows stop above the dock. `false` shows the dock over them. |
| `nectar-dock-console-windows` | `"true"` / `"false"` | `"false"` | Show Command Prompt, batch script and PowerShell console windows (hosted by conhost) as running apps in the dock. Windows Terminal windows always show. |
| `nectar-debug-battery` | `"level,charging"`, e.g. `"15,false"` | unset | Development builds only. Fakes a battery at that level, for testing the low battery label on a desktop PC. Ignored in releases. |
| `nectar-dock-indicator` | `"bar"` / `"fixed"` / `"dots"` | `"bar"` | The mark under a running app. `"bar"` gets longer when the app has several windows, `"fixed"` is always the same bar, `"dots"` shows one dot per window (up to 4). |
| `nectar-dock-menu-items` | JSON array of `"calendar"`, `"settings"`, `"taskmgr"`, `"restart"`, `"clearicons"`, `"quit"` | all six | Which entries show under Nectar Options when you right-click the dock. The submenu is left out when none are on. |
| `nectar-dock-drives` | JSON array, e.g. `["C","D"]` | `[]` | Drive letters to show as dock buttons that open the drive in Explorer. Hidden in Legacy Mode. |
| `nectar-dock-names` | JSON object of `{"<app id>": "<name>"}` | `{}` | Custom names for pinned dock apps, set with Rename in the app's right-click menu. Only changes the name shown in the tooltip; an empty or unchanged name removes the entry. |
| `nectar-dock-hidden-apps` | JSON array of `{"id","name"}` | `[]` | Running apps hidden from the dock with Hide from Dock in the right-click menu. Restore them in Settings > Dock. |
| `nectar-dock-icon-only` | `"true"` / `"false"` | `"false"` | Minimal icon-only style (no background/padding around icons). |
| `nectar-start-menu` | `"nectar"` / `"fullscreen"` / `"search"` / `"windows"` | `"nectar"` | What a lone Windows key press and the dock's Start button open: Nectar's big menu, its full screen list, its search bar at the top, or the Windows Start menu. The Windows one also opens when Nectar can't answer, in fullscreen apps, in Legacy Mode and with Ctrl+Esc. |
| `nectar-start-pins` | JSON array of `{"name","path","executable","args"}` | the dock's pins and common Windows apps | Apps pinned in Nectar's Start menu, up to 14. |
| `nectar-start-icon` | `"default"` / `"windows"` / `custom:<data URI>` | `"default"` | Start button icon in the dock: the Nectar logo, the Windows logo, or an uploaded image (`custom:` followed by its data URI). |
| `nectar-dock-adaptive` | `"true"` / `"false"` | `"false"` | Fixed dock only. Stretch the dock to full width like a traditional taskbar while a window is maximized, and contract back when it's restored. |
| `nectar-dock-float-gap` | `"0"` / `"8"` / `"16"` / `"28"` | `"0"` | Lifts the dock off the bottom edge by this many pixels so it floats like an island, with rounded corners all round. `"0"` keeps it attached. Ignored while the adaptive dock is stretched.|
| `nectar-dock-win-number-enabled` | `"true"` / `"false"` | `"true"` | When the taskbar is replaced, Win+1 through Win+9 activate the matching pinned dock app (focus/minimize if running, launch otherwise) instead of the native taskbar slots. |
| `nectar-dock-mixed-reorder` | `"true"` / `"false"` | `"false"` | `"false"` = pinned and running icons stay in two separate groups with a divider between them. `"true"` = a single group — any icon, pinned or not, can be dragged anywhere. |

### Notch

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-notch-edge-area`, `nectar-dock-edge-area` | `"full"` / `"narrow"` | `"full"` | Smart and peek only. `full` reacts to the cursor anywhere along the top edge (notch) or bottom edge (dock). `narrow` only reacts near the notch or dock itself (60 px either side), so the screen corners are ignored. |
| `nectar-notch-open` | `"hover"` / `"click"` | `"hover"` | Whether the notch opens when the pointer is over it or only on a click. Set in Settings > Notch > Open the notch. |
| `nectar-notch-offset` | number string (px) | `"0"` | Moves the notch left (negative) or right of the centre. Set in Settings > Notch > Position. |
| `nectar-notch-cycle-hotkey` | shortcut string | `""` | Global shortcut that opens the notch, then moves to the next panel on each press. |
| `nectar-notch-edge-delay` | number string (ms) | `"200"` | Smart and peek notch only. How long the cursor has to rest on the top edge before the notch peeks, so sweeping across a maximized window's tabs doesn't trigger it. `0` peeks instantly. Maximum `2000`. Set in Settings > Notch > Edge delay. |
| `nectar-notch-mode` | `"fixed"` / `"smart"` / `"peek"` | `"fixed"` | Notch (top bar) visibility behavior. **fixed** = always visible, never auto-hides (including over fullscreen apps — matches a real hardware notch, which doesn't disappear either). **smart** = hides when overlapped by another window/fullscreen app, reveals on hover. **peek** = hidden until cursor approaches the top edge, a media event, or a notification. Smart/peek reveal and are fully clickable on hover even over a fullscreen app (only a thin strip right at the screen edge stays click-through, so it never steals input meant for another app). Unlike the Dock, the notch never reserves desktop work-area space, so it never leaves a gap above maximized windows' content. |
| `nectar-notch-timer-progress` | `"true"` / `"false"` | `"true"` | Show an edge progress bar along the bottom of the notch while a timer or Pomodoro session is active. |
| `nectar-notch-scroll-direction` | `"down"` / `"up"` | `"down"` | Which way to scroll over the notch to reach the next panel. `"down"` goes to the next panel when you scroll down; `"up"` reverses it. |
| `nectar-notch-scroll-volume` | `"true"` / `"false"` | `"false"` | Scroll with mouse wheel over the volume, brightness and mixer sliders to adjust them. |
| `nectar-agent-api` | `"true"` / `"false"` | `"false"` | Let AI agents on this computer show their status next to the notch. When on, Nectar listens on `127.0.0.1` only, on a random port, and writes the port and a token to `agent.json` in the settings folder. Agents report with `nectar.exe agent <working|needs-input|done|error|clear> [--name NAME] [--project PROJECT]`. Takes effect after a restart. |
| `nectar-agent-sounds` | `"true"` / `"false"` | `"true"` | Play a sound when an AI agent needs input, finishes or fails. Each of the three sounds can be replaced with your own mp3, wav, ogg or m4a file (up to 3 MB) from Settings > Notch > AI agents; the files are kept in the `sounds` folder in the settings folder. |
| `nectar-agent-sound-needs_input`, `nectar-agent-sound-done`, `nectar-agent-sound-error` | `"true"` / `"false"` | `"true"`, `"false"`, `"true"` | Turn the sound for one state on or off (needs input, done, error). Only used while `nectar-agent-sounds` is on. The done sound is off by default. |
| `nectar-shelf-persist` | `"true"` / `"false"` | `"false"` | Keep the notch shelf's items after Nectar restarts. The shelf holds files (as links, not copies) and text dropped on the notch; at most 10, newest first. Off clears them when Nectar closes. Files that no longer exist are dropped on start. |
| `nectar-notch-remember-mode` | `"true"` / `"false"` | `"false"` | When the cursor leaves the notch and comes back, reopen the Control Center or Calendar panel you were on instead of resetting to the default (status or music). |
| `nectar-panel-control-center-enabled` | `"true"` / `"false"` | `"true"` | Include the Control Center when scrolling through the notch panels. |
| `nectar-panel-status-enabled` | `"true"` / `"false"` | `"true"` | Include the Status panel when switching panels. It is also skipped when no status widgets are set. |
| `nectar-panel-shelf-enabled` | `"true"` / `"false"` | `"true"` | Include the Shelf panel and accept files and text dropped on the notch. |
| `nectar-panel-order` | JSON string, e.g. `"[\"status\",\"music\"]"` | unset | Order of the notch panels when scrolling: `command-center`, `status`, `music`, `calendar`, `shelf`. Missing panels are added at the end. Unset keeps the default order, where Music moves in front of Status while something plays. Set in Settings > Notch > Panel Order. |
| `nectar-cc-layout` | JSON string | unset | Which Control Center items show, and their order: `{"tiles":[...],"buttons":[...],"sliders":[...]}`. Tiles: `network`, `dock-mode`, `bluetooth`, `notch-mode`. Buttons: `dnd`, `battery-saver`, `tray`, `notifications`, `settings`, `restart`. Sliders: `volume`, `brightness`. An item that is not listed is hidden. A missing list shows all its items in the default order. Set in Settings > Notch > Control Center layout, by dragging items in, out and around like the status widgets. |

### Monitors

The dock and the notch each choose their monitors separately. In Settings this is the **Show On** dropdown on the Dock and Notch tabs.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-dock-monitor-mode` | `"primary"` / `"all"` / `"specific"` | `"primary"` | Where the dock appears. **primary** = your primary display only. **all** = every connected display gets its own dock. **specific** = the single display named in `nectar-dock-monitor-id`. |
| `nectar-dock-monitor-id` | string | `""` | Windows display name of the monitor to use when the dock mode is `"specific"` (for example `\\.\DISPLAY2`). Set automatically when you pick a monitor in Settings. |
| `nectar-notch-monitor-mode` | `"primary"` / `"all"` / `"specific"` | `"primary"` | Where the notch appears. Same values as the dock. |
| `nectar-notch-monitor-id` | string | `""` | Windows display name of the monitor to use when the notch mode is `"specific"`. Set automatically when you pick a monitor in Settings. |

If the chosen monitor is unplugged, Nectar falls back to the primary display.

With **All Monitors** and more than one display, the **Per-Monitor Behavior** toggle on the Dock and Notch tabs gives each monitor its own Fixed / Smart / Peek. Turning it off goes back to one behavior for all of them.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-dock-mode-by-monitor` | JSON string | `"{}"` | Per-monitor dock behavior: a JSON object mapping each Windows display name (as in `nectar-dock-monitor-id`) to `"fixed"`, `"smart"` or `"peek"`. A monitor without an entry uses `nectar-dock-mode`. |
| `nectar-notch-mode-by-monitor` | JSON string | `"{}"` | Same as above for the notch, falling back to `nectar-notch-mode`. |

### Weather

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-weather-enabled` | `"true"` / `"false"` | `"true"` | Show weather widget in the notch status bar. |
| `nectar-weather-city` | string | `""` | Manually set city name for weather. Empty string = auto-detect via IP geolocation (HTTPS only). If detection fails and no city is set, no weather is shown. |
| `nectar-weather-lat` | number string | (auto) | Latitude coordinate for weather. Set automatically when a city is selected. |
| `nectar-weather-lon` | number string | (auto) | Longitude coordinate for weather. Set automatically when a city is selected. |
| `nectar-weather-cached-temp` | number string | (none) | Cached temperature value shown before next API fetch. |
| `nectar-weather-cached-condition` | string | (none) | Cached weather condition text (e.g. "Partly Cloudy"). |
| `nectar-weather-ip-location` | JSON `{"lat":0,"lon":0,"city":""}` | (none) | The last location found from the IP address, kept so the weather still loads when the lookup fails. Set automatically. |
| `nectar-temp-unit` | `"celsius"` / `"fahrenheit"` | `"celsius"` | Temperature display unit. |

### Modules

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-calendar-enabled` | `"true"` / `"false"` | `"true"` | Show the calendar in the notch's calendar panel. |
| `nectar-timer-enabled` | `"true"` / `"false"` | follows `nectar-calendar-enabled` | Show the countdown timer (presets and a custom time) in the notch's calendar panel. |
| `nectar-timer-sound-enabled` | `"true"` / `"false"` | `"true"` | Play a short chime when the countdown timer finishes. |
| `nectar-stopwatch-enabled` | `"true"` / `"false"` | follows `nectar-calendar-enabled` | Show the stopwatch (with laps) next to the timer. |
| `nectar-dual-clock-enabled` | `"true"` / `"false"` | `"false"` | Show a second clock for another time zone next to the time in the notch. Follows `nectar-time-format-24h`, and shows `+1` / `−1` when that zone is on a different day. |
| `nectar-dual-clock-zone` | IANA time zone string | `"UTC"` | Time zone of the second clock, for example `"Asia/Tokyo"`. Set by searching a city or time zone in Settings › Notch › Dual Clock. |
| `nectar-dual-clock-label` | string | `"UTC"` | Name shown beside the second clock, for example `"Tokyo"`. |
| `nectar-notch-date-enabled` | `"true"` / `"false"` | `"false"` | Show the date next to the time in the notch. Settings > Notch > Date. |
| `nectar-notch-date-format` | `"weekday"` / `"date"` | `"weekday"` | How the date is written. **weekday** = weekday and day, like `Thu Nov 19`. **date** = only the day and month, like `Nov 19`. Follows the language. |
| `nectar-notch-date-position` | `"left"` / `"right"` | `"left"` | Which side of the time the date sits on. |
| `nectar-calendar-view` | `"day"` / `"week"` / `"month"` / `"agenda"` | `"month"` | Which view the notch calendar shows once a calendar source is connected. Set by the Day / Week / Month / Agenda switcher in the notch. |
| `nectar-calendar-window-view` | `"day"` / `"week"` / `"month"` / `"agenda"` | `"month"` | Which view the Calendar window opens on. It remembers the last one you used. |
| `nectar-calendar-hidden` | JSON array of strings | `[]` | Calendars you switched off in the Calendar window. Set by the window. |
| `nectar-clock-tab` | `"timer"` / `"stopwatch"` | `"timer"` | Which tab the notch clock panel opens on. It remembers the last one you used. |
| `nectar-music-mode-enabled` | `"true"` / `"false"` | `"true"` | Enable interactive music media widget. |
| `nectar-music-compact-notch` | `"true"` / `"false"` | `"true"` | Show compact music display (visualizer + artwork) in collapsed notch. |

### Calendar Sync (links and CalDAV)

Read-only sync of your calendars into the notch calendar. Open Settings › Notch › Calendar Sync (shown while Calendar is on). There are two ways to connect, and you can use both at once. Nectar never writes to a server.

- **Calendar links** need no password: paste a Google, iCloud, Outlook, Proton, Nextcloud or any other `.ics` / `webcal://` link. Repeating events, exceptions and time zones are expanded locally.
- **CalDAV account** (Nextcloud, iCloud, or any CalDAV server) also reads private calendars, using an app password.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-caldav-enabled` | `"true"` / `"false"` | `"false"` | Whether calendar sync is active. Set to `"true"` when you connect and `"false"` when you disconnect. Read only to carry over an account from 1.13.0 or older; accounts are now kept in `calendar_accounts.json`, up to 6. |
| `nectar-caldav-url` | string | `""` | Server address, for example `cloud.example.com`. A bare host is expanded to `/remote.php/dav/`; you can also give a full CalDAV URL. iCloud uses `https://caldav.icloud.com` (filled in for you) with an app-specific password. Read only to carry over an account from 1.13.0 or older; accounts are now kept in `calendar_accounts.json`, up to 6. |
| `nectar-caldav-username` | string | `""` | Account username. Read only to carry over an account from 1.13.0 or older; accounts are now kept in `calendar_accounts.json`, up to 6. |
| `nectar-caldav-interval` | number string | `"15"` | Minutes between background syncs. Minimum `5`. |

`nectar-caldav-interval` applies to every source, links included. After Nectar restarts or crashes it syncs right away instead of waiting out the interval, and retries a few times if the network isn't back yet.

Secrets are **not** in `settings.json`. The CalDAV app password lives in Windows Credential Manager as `Nectar CalDAV`, and each calendar link (which acts like a password, since anyone holding it can read the calendar) lives there as `Nectar Calendar Link`. Everything else is local to the app config directory:

| File | Contents |
|------|----------|
| `calendar_links.json` | The names and provider of your calendar links (not the links themselves). |
| `calendar_cache.json` | Synced events, so the calendar works offline. Nothing is sent to any third-party service. |

Removing a link or disconnecting the account deletes its stored secret and cached events. If a CalDAV server rejects the login, automatic syncing of that account pauses until you reconnect, so a wrong password can't trigger a lockout. Events from 35 days back to 95 days ahead are synced.

### Music Appearance

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-media-layout` | `"classic"` / `"compact"` | `"classic"` | Expanded player style. **classic** = large album art. **compact** = small thumbnail + controls. |
| `nectar-media-ambience-enabled` | `"true"` / `"false"` | `"true"` | Colored ambient glow behind expanded album art. |
| `nectar-media-compact-glow-enabled` | `"true"` / `"false"` | `"true"` | Glow effect around the collapsed compact thumbnail. |
| `nectar-media-visualizer-enabled` | `"true"` / `"false"` | `"true"` | Audio visualizer bars in music mode. Also accepts `nectar-visualizer-enabled` (legacy alias). |
| `nectar-media-album-art-enabled` | `"true"` / `"false"` | `"true"` | Show album artwork in the notch music display. |
| `nectar-media-artwork-theme` | `"true"` / `"false"` | `"false"` | Tint the notch music panel with colors extracted from the album art. |

### Overlays

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-volume-overlay-enabled` | `"true"` / `"false"` | `"true"` | Show Nectar volume HUD when volume changes (replaces native Windows OSD). |
| `nectar-volume-edge-enabled` | `"true"` / `"false"` | `"true"` | Trigger volume HUD by hovering the left screen edge. |
| `nectar-brightness-overlay-enabled` | `"true"` / `"false"` | `"true"` | Show Nectar brightness HUD when brightness changes. |
| `nectar-brightness-edge-enabled` | `"true"` / `"false"` | `"true"` | Trigger brightness HUD by hovering the right screen edge. |
| `nectar-edge-delay` | number string (ms) | `"300"` | How long the cursor has to rest on the left or right screen edge before the volume or brightness HUD appears. `0` shows it instantly. Only the edge strip of the primary monitor counts, so being on another monitor never opens the HUD. |
| `nectar-volume-side` | `"left"` / `"right"` | `"left"` | Screen edge the volume slider appears on. The brightness slider is moved to the opposite edge when both would share one. |
| `nectar-brightness-side` | `"left"` / `"right"` | `"right"` | Screen edge the brightness slider appears on. |

### Appearance

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-theme-mode` | `"auto"` / `"dark"` / `"light"` / `"custom"` / `"adaptive"` | `"dark"` | Theme mode. **auto** = dark or light, following the Windows app mode. **dark** = dark translucent. **light** = light translucent. **custom** = user-picked color. **adaptive** = follows Windows system accent color. The Presets in Settings › Appearance set `custom` mode with a matching color, saturation, brightness and accent. |
| `nectar-theme-color` | hex string | `"#007aff"` | Custom theme color (used in `custom` and `adaptive` modes). |
| `nectar-theme-opacity` | float string | `"0.80"` | Background opacity (0.1 to 1.0). |
| `nectar-theme-saturation` | float string | `"0.50"` | Color saturation for custom/adaptive themes (0.0 to 1.0). |
| `nectar-theme-brightness` | float string | `"0.15"` | Background brightness for custom/adaptive themes (0.0 to 1.0). |
| `nectar-theme-newyear` | `"true"` / `"false"` | `"false"` | New Year theme: gold on midnight blue over your chosen colors, which are kept. Wins over the winter theme. Everyone sees it for a moment at midnight on December 31, with a countdown and fireworks. |
| `nectar-theme-winter` | `"true"` / `"false"` | `"false"` | Winter theme: an icy look over your chosen colors, which are kept. |
| `nectar-winter-snow` | `"true"` / `"false"` | `"true"` | Falling snow in the notch and dock while the winter theme is on. |
| `nectar-theme-style` | `"solid"` / `"frosted"` / `"liquid"` / `"material"` | `"solid"` | How the notch, dock and volume/brightness overlays are drawn. **solid** = plain fill. **frosted** = milky haze with fine grain. **liquid** = clear glass with bright rims and a sheen. **material** = Material You tonal palette built from the accent color (the Windows accent when the accent is `mono`). Picking a style in Settings also sets `nectar-theme-opacity` to the value it is tuned for (0.8, 0.6, 0.45, 0.96). The notch and dock windows are transparent, so the glass styles show a blurred copy of the wallpaper on their monitor behind them, lined up with the screen (a solid color desktop shows that color). When an app window is behind them, they switch to a see-through tint so that window shows through instead. The volume/brightness overlays always use the tint. The notch uses a denser fill (at least 82%) while the calendar, command center or shelf is open, so the text stays readable. Legacy Mode always uses Solid with monochrome highlights. |
| `nectar-glass-wallpaper` | `"true"` / `"false"` | `"false"` | Frosted and Liquid only. Show a blurred copy of the desktop wallpaper behind the notch and dock, and the window behind them when there is one. Off keeps the plain tint. Animated wallpapers (Wallpaper Engine) are not shown. |
| `nectar-sync-windows-accent` | `"true"` / `"false"` | `"false"` | Only with a custom accent (`nectar-theme-accent` = `custom`). Also sets the Windows system accent to `nectar-theme-accent-color`: the DWM `AccentColor`, `ColorizationColor` and `ColorizationAfterglow` values and the Explorer `AccentColorMenu`, `StartColorMenu` and `AccentPalette` values under `HKCU`. The first time it is turned on Nectar saves the previous values to `windows-accent-backup.json` in the settings folder, and turning it off writes them back and deletes the file. |
| `nectar-theme-accent` | `"mono"` / `"system"` / `"custom"` | `"mono"` | Color for toggles, active buttons, sliders, progress bars and today's date. **mono** = the text color (the classic look). **system** = Windows accent. **custom** = `nectar-theme-accent-color`. Ignored in Legacy Mode. |
| `nectar-theme-accent-color` | hex string | `"#0a84ff"` | Accent used when `nectar-theme-accent` is `custom`. |
| `nectar-corners-enabled` | `"true"` / `"false"` | `"false"` | Render rounded screen corner overlays on top edges. |

### Status Widgets

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-net-widget-mode` | `"speed"` / `"status"` | `"speed"` | What the `net` status widget shows. **speed** = live upload and download speed. **status** = an icon for Wi-Fi, Ethernet or offline, with a tooltip. Set in Settings > Notch > Network widget. |
| `nectar-notch-hotkey` | string | `""` | Global shortcut that hides the notch until pressed again, written like `"Ctrl+Alt+N"`: any of Win, Ctrl, Alt, Shift, then one key (same keys as `nectar-dock-search-shortcut`). Empty is off. If another program already uses the shortcut, Nectar logs it and the shortcut does nothing. Set in Settings > Notch > Shortcut by clicking the box and pressing the keys. The hidden state is not saved: the notch is back after a restart. |
| `nectar-status-widgets` | JSON string | `{"left":["weather"],"right":["battery"]}` | Widget layout in collapsed notch. Available: `"weather"`, `"battery"`, `"bluetooth"` (battery of connected Bluetooth devices, lowest first), `"cpu"`, `"ram"`, `"disk"`, `"net"`, `"ping"`, `"keyboard"` (Windows: the layout of the window you are typing into). The `"battery"` widget (and its low-battery/charging pulses) is automatically suppressed on desktops with no physical battery — detected via Windows' `PowerManager.BatteryStatus`, not the browser's Battery API (which fakes a permanent "100%, charging" reading on desktops). It's also silently dropped from a placed config on such machines, even if set manually or imported from a laptop's settings file. |
| `nectar-ping-host` | `"host:port"` | `"1.1.1.1:443"` | Target of the `"ping"` status widget. It measures how long a TCP connection takes every 5 seconds, only while the widget is placed. |

Example:
```json
{
  "nectar-status-widgets": "{\"left\":[\"cpu\",\"ram\"],\"right\":[\"battery\",\"net\"]}"
}
```

### System

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nectar-scale` | float string | `"1.0"` | UI scale factor (0.8 to 1.3). Changing this re-registers AppBars to resize the reserved screen area. |
| `nectar-low-battery-threshold` | integer string | `"20"` | Battery percentage that triggers the low-battery alert pulse (5 to 50, step 5). |
| `nectar-auto-update` | `"true"` / `"false"` | `"false"` | Check for and download updates automatically on startup. |
| `nectar-update-channel` | `"stable"` / `"prerelease"` | `"stable"` | Which releases the updater offers. `"prerelease"` also offers releases published with the pre-release flag, the newest release wins. Never offers a version lower than the running one. Settings > About > Get pre-releases. |
| `nectar-show-update-indicator` | `"true"` / `"false"` | `"true"` | Show a green dot on the notch when an update is available. |
| `nectar-time-format-24h` | `"true"` / `"false"` | `"false"` | Use 24-hour clock format in the notch. When `"false"`, displays 12-hour format with AM/PM. |
| `nectar-week-start` | `"auto"` / `"sunday"` / `"monday"` | `"auto"` | First day of the week in the notch and Calendar window. `"auto"` follows the language's region. |
| `nectar-language` | `"system"` / language code, e.g. `"en"` | `"system"` | UI language: `en`, `tr`, `de`, `es`, `fr`, `pl`, `zh` and `ar` (Arabic mirrors the Settings and Calendar windows right to left). `"system"` follows the Windows display language and falls back to English when that language has no translation. Missing keys in a translation fall back to English. Translations live in `src/locales/<code>.json` and are registered in `src/i18n.ts` and `src-tauri/src/i18n.rs` (tray menu). Calendar dates and times follow this language too. |
| `nectar-tour-seen` | `"1"` | unset | Set once the first-run tour has been finished or skipped. Delete it to see the tour again, or use Settings > About > Replay Tour. |
| `nectar-moved-notice` | `"never"` / time in milliseconds | unset | The Sonder Studio notice shown once to people updating. `"never"` hides it (also set on new installs); a time hides it until then. |
| `nectar-legacy-mode` | `"true"` / `"false"` | `"false"` | Keep the classic notch and dock. Turns off features added after 1.4 (dock Task View, Recycle Bin and drive buttons, and later additions). Settings > General > Legacy Mode. |
| `nectar-game-mode` | `"true"` / `"false"` | `"false"` | While a full-screen app is in front, the notch and dock are hidden and the keyboard and mouse hooks are removed. |
| `nectar-ram-saver` | `"true"` / `"false"` | `"false"` | Hand unused pages back to Windows a few seconds after you stop interacting, and re-trim while the app stays idle. The app is a WebView2 host, so most of its footprint is cache that Chromium would otherwise keep resident forever; this is what brings it from ~125 MB down to ~20 MB of private working set. Applied live, no restart. Settings > General > Memory Saver. |
| `nectar-ram-ultra` | `"true"` / `"false"` | `"false"` | Adds `--disable-gpu` to the WebView2 arguments, which removes the GPU process and about 140 MB of commit at the cost of software rasterising the blur effects. **Requires a restart** (WebView2 reads its arguments once at startup). Settings > General > Maximum Memory Saving. |

### Internal (Do Not Edit Manually)

| Key | Type | Description |
|-----|------|-------------|
| `nectar-first-run` | sentinel | Set to `"done"` after first launch. Triggers splash screen if absent. |
| `nectar-app-version` | string | Last known app version. If it differs from current, splash screen is shown on update. |

## Event System

Nectar uses two Tauri events for settings synchronization:

### `settings-changed`
- **Emitted by:** `save_setting` command (frontend or backend)
- **Payload:** `{ "key": "nectar-...", "value": ... }`
- **Purpose:** Broadcasts changes made through the Nectar UI to all windows
- **Key format:** Nectar-prefixed keys as-is (e.g. `"nectar-dock-mode"`)

### `settings-external-changed`
- **Emitted by:** File watcher (detects external edits to `settings.json`)
- **Payload:** `{ "key": "nectar-...", "value": ... }` or `{ "key": "nectar-...", "value": null }` for removed keys
- **Purpose:** Broadcasts changes made by external editors (VS Code, notepad, scripts)
- **Key format:** Nectar-prefixed keys as-is
- **Behavior:** Also syncs values to `localStorage` for instant frontend reads

### Flow
```
External editor saves settings.json
    ↓
File watcher detects change (ReadDirectoryChangesW)
    ↓
Diffs against SETTINGS_CACHE
    ↓
Emits settings-external-changed for each changed/removed key
    ↓
useSettingsSync hook updates React state + localStorage
    ↓
UI re-renders with new values
```

## Example: Changing Dock Mode via Script

```powershell
# PowerShell: switch dock to smart mode
$json = Get-Content "$env:APPDATA\com.kua8.nectar\settings.json" | ConvertFrom-Json
$json.'nectar-dock-mode' = 'smart'
$json | ConvertTo-Json | Set-Content "$env:APPDATA\com.kua8.nectar\settings.json"
```

```python
# Python: disable dock
import json, os
path = os.path.join(os.environ['APPDATA'], 'com.kua8.nectar', 'settings.json')
with open(path) as f: settings = json.load(f)
settings['nectar-dock-enabled'] = 'false'
with open(path, 'w') as f: json.dump(settings, f)
```

## Notes

- All boolean values are strings (`"true"` / `"false"`) for consistency with `localStorage`.
- The `useSettingsSync` hook auto-converts `"true"` / `"false"` strings to booleans.
- `auto-hide` mode values in `nectar-dock-mode` and `nectar-notch-mode` are legacy aliases for `smart` — they are mapped automatically.
- Changing `nectar-scale` triggers AppBar re-registration to adjust reserved screen space.
- Theme changes (`nectar-theme-*`) are applied by reading all theme values from `localStorage` and calling `applyTheme()` — the theme system depends on all the theme keys being in sync.
