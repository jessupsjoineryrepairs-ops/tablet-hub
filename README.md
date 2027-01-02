# Wall Tablet Hub

Turns an old Android tablet into a smart home hub that hangs on the wall. It finds the devices on
your Wi-Fi by itself and controls them directly over your home network, the same way the Twinkly
app does. No extra box.

- **Home page:** your Google Photos albums as a slideshow, a big clock, the weather from your own weather station, today's
  calendar, the shopping list count, your scenes, and a button for each room (including Outside).
- **Rooms:** every device has two buttons: the big one switches it on and off, the right-hand one opens its colours,
  effects, brightness, heat pump settings, TV remote and so on.
- **Cameras:** swipe left from the home page for a wall of live cameras (Tapo and other RTSP cameras). Arlo cameras open
  on Arlo's own page from the Cameras tab.
- **Calendar and shopping list:** your Google Calendar (see and add events) and a shopping list that is the same list as on
  your phone (Google Tasks).
- **Talk to it:** say "Hey Nova" (or whatever name you choose), then "heat pump to 21", "add milk and eggs to the
  shopping list", "what's on tomorrow?". Free, and it works offline: the listening happens on the tablet itself.
- Light by day, **dark at night** (and dims itself), rescans for new devices every 15 minutes, and starts by itself when
  the tablet turns on. Works from your phone too: open `http://<tablet-address>:8080` on the same Wi-Fi.
- **No sounds from 10 PM to 8 AM**, on any screen: cards, messages, announcements, camera alerts and the doorbell only show. Alarms, timers and
  reminders you set still sound, and so does anything you start or ask for. Code: `public/hush.js`.

## Using it on your phone (Oppo foldable)

The hub is a web app, so your phone can open it, and it can be installed on the home screen like a normal app
(own icon, no browser bars). The layout adapts to the narrow cover screen and the unfolded inner screen.

**At home (same Wi-Fi):** in Chrome on the phone open `http://<tablet-address>:8080` (the tablet prints the address when
the hub starts), then Chrome menu ⋮ → **Add to Home screen** (or **Install app**). To get the full "installed app" look
over plain `http`, do this once in Chrome: open `chrome://flags`, search *Insecure origins treated as secure*, enter
`http://<tablet-address>:8080`, set it to **Enabled**, relaunch Chrome, then install again.

**Away from home:** don't open the hub to the internet. Install **Tailscale** (free) on the tablet and the phone, sign in
to the same account on both, then open `http://<tablet's Tailscale address>:8080` on the phone. Only your own devices
can reach it.

The phone never dims at night and doesn't listen for "Hey Nova"; only the wall tablet does that.

### Scene widget on your phone

The Home app has a home-screen widget with up to four scenes, one tap each: long-press the phone's home screen →
Widgets → **Home scenes**. Choose its scenes in Settings ⚙ → More → **Your phone** → *Scenes widget for your phone* (until you do, it shows the first
four). Tap the widget's title to reload it. A scene that switches someone's internet still needs the PIN, so run that one
on the hub.

### New devices on the Wi-Fi are blocked until allowed

With eero connected and a PIN set, a device the hub has never seen is blocked within about a minute, and a card says so. Allow it with the PIN
from the card or the Internet page. This stops a phone getting past its block by changing its private Wi-Fi address. The tablet the hub runs on
is never blocked. Switch: Settings → Kids' internet → New devices. Code: `guardNew` in `adapters/eero.js`.

A phone that must never lose the internet: Internet page → tap its name → **Always keep online** (needs the PIN). It leaves any group,
nobody can block it, and a block put on in the eero app is lifted. Code: `keepOnline` in `adapters/eero.js`.

### Look through the tablet's camera

On your phone: tap **Tablet camera** on the home page (or Cameras → **Hub tablet camera**), then the PIN. That widget shows on phones only, never on
the tablet; hold and drag it to move it, or change and delete it in Settings → Widgets. The tablet's front camera comes on with a red "Camera on" message and a
chime, and goes off when you close it, when someone taps Stop on the tablet, or after five minutes. Tap **Talk** to speak through the tablet and hear the room; the microphone is off
until then, and talking needs the Home app on the phone. Nothing is recorded. It needs a PIN
(Settings → Kids' internet) and, once on the tablet, Cam Feed → Settings → **Allow the front camera**. Code: `core/tabletcam.js`.

**The music with a turn of the hand.** Cam Feed → Settings → **Turn the music with your hand** (off until you turn it on). Hold an open hand up to the
tablet, palm to the screen, until the dial shows; the music then goes along with it like with a knob: clockwise is louder, anticlockwise softer. The hand coming back changes
nothing, so it can turn again and again, or go round in circles; held very far round it goes on by itself. Where the hand is taken away the music stays. What turns out to be a wave is put back. Only the music changes: the
doorbell, timers and Nova stay as loud as they were. The camera is on only while music plays on the tablet and the hub is on its screen; it goes off a few
seconds after the music stops. The tablet looks at the pictures itself; none is kept or sent. Code: `public/hands.js`, `public/hand/`, `tools/hand/`.

### Messages from your phone on the hub

When a text, WhatsApp, Messenger message or call comes in on your phone, a big card at the top of the hub shows who it's from
for 10 seconds. Tap it to read the message, or swipe it away. Until it's tapped it shows only the sender ("Message from Mum · WhatsApp"),
because everyone in the house can see the wall. Settings ⚙ → More → **Your phone** lets you show the message too, or nothing, and *Quiet at night* hides them during
the night dimming hours. Nothing is saved: the hub forgets them after two hours.

**The Home app on the tablet:** the same app shows the hub full screen on the tablet itself, and opens the real YouTube, Spotify, Google,
Maps, MetService and Netflix websites in a window on top of it, with a Close button. It is all one app, so it also works while the
tablet is pinned (pin **Home**, not Chrome). To install: Settings ⚙ → More → **Install the Home app**. Then tap **Make it the home screen** there:
the Home button always comes back to the hub, so it needs no pinning, and Spotify and Netflix open as the real apps (their websites don't play in
a page on a tablet). Without pinning, anyone can leave the hub: lock Android's Settings, the Play Store and Termux with the tablet's own app lock.

One-time setup on the phone: install the latest **Home** app (`hub.apk` from the *Phone app* release), open the hub in it,
go to Settings ⚙ → **Phone** → **Turn on for this phone**, find **Home** in Android's list and allow it. On OPPO phones
also give the Home app *Allow background activity* (App management → Home → Battery usage). It works on the home Wi-Fi,
and away from home when the app has the Tailscale address. Code: `core/phone.js`, `android/app/src/phone/.../NoticeListener.java`.

## What it can control

| Type | Brands that work locally |
|---|---|
| Lights | **Twinkly** (switched off since December 2026: the hub leaves the Christmas tree alone), **Nanoleaf** (incl. effects), **Tapo bulbs and light strips**, Philips Hue, WiZ, LIFX, Govee*, Yeelight*, WLED, Shelly, Tasmota, TP-Link Kasa |
| Plugs and switches | **Tapo plugs** (P100/P105/P110 with power use), TP-Link Kasa old and new (incl. power strips), Shelly, Tasmota, WiZ |
| Heat pumps / air con | **Sensibo** (on/off, mode, temperature, fan, swing, "off in…" timer, room temperature and humidity; uses Sensibo's official online API with an API key) |
| Fans / purifiers | **Dyson** Pure Cool, Hot+Cool, Humidify+Cool (on/off, speed 1–10, auto, swing, night mode). Sign in once with your MyDyson account (Settings → Devices → Add a device → Connect an account → Dyson; Dyson emails a code), or type the Wi-Fi name and password from the sticker on the fan (most fans from before 2021; no account needed), then it is controlled locally. It lands in Valour's Room by itself |
| Speakers | Sonos, Google/Nest speakers, Chromecast |
| TVs | Samsung (2016+), LG webOS, Fire TV / Fire Stick, Roku and Roku TVs, Chromecast / Google TV |
| Cameras | **Arlo** cameras and doorbell through Arlo's own page (Cameras tab), live video from any camera with RTSP: **Tapo**, Reolink, Eufy (RTSP on), Hikvision, Dahua/Amcrest, most ONVIF cameras |

\* Govee and Yeelight: switch on **LAN Control** in their app first.

**These can't be controlled locally** (they only work through their company's cloud). The hub
still lists them under *Other things on your Wi-Fi*, with a note:
Ring and Nest cameras and doorbells, Blink, most Smart Life / Tuya devices, Tapo hubs and
their sensors, Amazon Echo, LG TVs (not yet supported).

## Setting up the tablet

**You need:** Android 7 or newer. Every Samsung Galaxy Tab A from 2016 on qualifies. To check: Settings → About tablet → Software information.

Do these in order. Steps 1–8 take about half an hour, most of it waiting for downloads.

1. **Start fresh.** Factory reset the tablet (Settings → General management → Reset → Factory data reset) and go
   through the welcome screens: connect to your home Wi-Fi. Sign in with a Google account when asked (it keeps Chrome and
   the Play Store updated); a spare or family account is fine. Then Settings → Software update → Download and install, until it says it's up to date.
2. **Install F-Droid** (an app store): open the tablet's browser, go to **f-droid.org**, tap *Download F-Droid* and open
   the file. Allow "install unknown apps" for the browser when asked.
3. In F-Droid, install **Termux** and **Termux:Boot**. Don't use the Play Store version of Termux: it's out of date and
   won't work. Open **Termux:Boot** once and close it (this lets the hub start when the tablet turns on).
4. **Install the hub.** Open **Termux** and type this line exactly, then press Enter:

   ```
   pkg upgrade -y && pkg install -y git && git clone https://github.com/jessupsjoineryrepairs-ops/tablet-hub.git && bash tablet-hub/install.sh
   ```

   It takes 10–15 minutes. If it asks **y/n**, type **y**; if it asks about a "configuration file", just press Enter.
   When it says **Done!**, the hub is running. (Tip: the ↑ key above the keyboard brings back the last line you typed.)
   If you see `library "libcrypto…" not found`, Termux wasn't up to date: type `pkg upgrade -y`, then the line above again.
   Then: Android Settings → Apps → Termux → Battery → **Unrestricted** (on some tablets "Don't optimise"), so Android
   doesn't stop it.
5. **Show the hub full-screen.** Either way works; Chrome is free.

   **A. Chrome (free).**
   1. Open **Chrome**, go to `localhost:8080`. When it asks to use the **microphone**, tap **Allow** (if it doesn't ask:
      tap the icon left of the address → Permissions → Microphone → Allow).
   2. Chrome ⋮ menu → **Add to Home screen** (or **Install app**) → Add. Open the hub from that icon from now on: it runs
      full-screen, without the address bar or Android's buttons. (An icon made before the end of 2026: remove it and add it again.)
   3. Tap the screen once after it opens: Chrome only plays the doorbell chime and spoken replies after a touch.
   4. **Keep the screen on:** the hub keeps the screen awake by itself while it's showing in Chrome. As a backup (and
      for when Chrome isn't open), Samsung's screen timeout has no "Never", so: Settings → About tablet → Software information → tap **Build number** 7 times
      ("Developer mode turned on"), then Settings → **Developer options** (at the bottom) → **Stay awake**: on. The
      screen then never sleeps while it's charging; the hub dims itself at night.

   **B. Fully Kiosk Browser** (Play Store: *Fully Kiosk Browser & Lockdown*). Its microphone and JavaScript Interface
   settings need **Fully PLUS** (a one-off licence of about NZ$15; without it they show a watermark). With PLUS, open
   Fully's settings (swipe in from the left edge → Settings) and set:
   - Web Content Settings → Start URL: `http://localhost:8080`
   - Web Content Settings → **Autoplay videos**: on, and **Autoplay audio**: on (for the doorbell chime)
   - Web Content Settings → **Enable Microphone Access**: on, and allow the microphone when Android asks
   - Web Browsing Settings → **Enable JavaScript Interface**: on (lets the doorbell and "Hey Nova" wake the screen and talk back)
   - Web Zoom and Scaling → Enable zoom: off; Advanced Web Settings → Enable pull to refresh: off
   - Device Management → **Keep screen on**: on, and **Launch on boot**: on
   - Then make it the home screen: Android Settings → Apps → ⋮ → **Default apps** → **Home app** → Fully Kiosk Browser.
   - Fully PLUS also has its own **Kiosk Mode** with a PIN, which stays locked after a restart; use that instead of step 6.
6. **Lock the hub on screen so the kids can't leave it (free, built into Android):**
   1. Settings → Display → Navigation bar → **Buttons** (pinning is easiest with the three buttons).
   2. Settings → Lock screen → Screen lock type → **PIN**, and choose a PIN the kids don't know.
   3. Settings → Biometrics and security → Other security settings → **Pin windows**: on, and inside it,
      **Ask for PIN before unpinning**: on. (Older tablets: Settings → Lock screen and security → Other security settings.)
   4. Open the hub (from its home-screen icon), tap the **Recents** button (|||), tap the hub's icon at the top of its
      preview, then **Pin this app**.

   Now the Home, Recents and notification buttons do nothing. **To get out:** hold **Back** and **Recents** together,
   then enter your PIN. Things to know:
   - Pinning ends when the tablet restarts (after an update or a long power cut). The hub itself starts again by itself,
     but with Chrome the tablet opens on the Samsung home screen: tap the hub icon, tap the screen once, and pin it
     again (step 6.4).
   - While pinned, the hub can't open other apps (such as the Arlo app button in a camera window). Arlo's own page
     (Cameras tab) opens inside the hub, so it still works. If it doesn't open while pinned, pin **Chrome** instead of
     the hub icon: open `localhost:8080` in Chrome, then pin Chrome. The hub's Settings PIN still protects settings,
     but someone could type a web address in Chrome's address bar.
   - The screen-lock PIN rarely shows, because the screen stays on. If it ever does, unlock it and the hub is still
     there, still pinned.
   - With Chrome, the doorbell and "Hey Nova" can't switch the screen on, which doesn't matter while it's always on.
7. **Lock the hub's settings too:** in the hub, Settings ⚙ → More → **Settings PIN**. After that the kids can still
   use everything else (lights, scenes, voice, cameras, shopping, calendar), but Settings and renaming, hiding or removing a
   device ask for the PIN, and so does switching anyone's internet (eero groups). Closing Settings locks them again. Forgot it? Unpin the tablet, open Termux and type
   `node tablet-hub/tools/reset-pin.js`.
8. **Look after the battery.** A tablet plugged in all the time can swell. If your tablet has
   Settings → Battery → **Protect battery** (stops charging at 85%), turn it on. If not, plug the
   charger into a smart plug and let the hub switch it on and off.

Just trying it out? Open Chrome on the tablet and go to `http://localhost:8080`.

## Moving the hub to a new tablet (for example the OPPO Pad Neo)

Your devices, rooms, scenes, keys and sign-ins move across with one command, so the TV, Fire Stick, Google, Spotify and
Arlo don't need setting up again. Every command below has no dashes in it except the web address; if your keyboard
changes the `-` in it, use the `-` key on the row above Termux's keyboard.

1. **On the new tablet:** connect to the home Wi-Fi and install all system updates (Settings → Software update).
2. **Install F-Droid** from f-droid.org in Chrome, then in F-Droid install **Termux**, **Termux:Boot**, **Termux:API** and
   **Termux:Widget**. Open Termux:Boot once and close it.
3. **Install the hub.** Open Termux and type these one at a time, pressing Enter after each (type **y** if it asks):

   ```
   pkg upgrade
   pkg install git
   git clone https://github.com/jessupsjoineryrepairs-ops/tablet-hub
   bash tablet-hub/install.sh
   ```

4. **Bring your settings across.** On the **old** tablet, open Termux and type `node tablet-hub/tools/move.js send`. It shows a
   line with its address and a 6-digit code: type that line in Termux on the **new** tablet. It says *Done* and the hub
   restarts with your settings.
5. **Stop Android killing it** (OPPO / ColorOS; do this for Termux, Termux:Boot and Termux:API, and later Hub Keeper):
   Settings → Apps → App management → the app → **Battery usage** → turn on *Allow background activity* and
   *Allow auto launch* (and *Allow foreground activity* if it's there). Also turn off Power saving mode (Settings → Battery),
   and in Recent apps pull the Termux card down (or tap its ⋮) and choose **Lock**.
6. **Turn on Developer options:** Settings → About tablet → Version → tap **Build number** 7 times. Then in Developer
   options turn on **Stay awake**, and **Disable child process restrictions** if you see it. If that switch isn't there
   (Android 13), do this once instead: put Settings and Termux side by side (split screen), turn on Developer options →
   **Wireless debugging**, tap *Pair device with pairing code*, and in Termux type `adb pair localhost:PORT CODE` with the
   port and code shown. Then type `adb connect localhost:PORT` with the port on the main Wireless debugging screen, and
   `adb shell settings put global settings_enable_monitor_phantom_procs false`. Wireless debugging can go off again after.
7. **Show it full-screen:** Chrome → `localhost:8080` → allow the microphone → ⋮ → **Add to Home screen**, as in step 5A
   above. Tap the screen once after it opens.
8. **Hub Keeper:** optional; install `keeper.apk` from this repo's `phone-app` release, open it once and tap Allow. Give it the same
   battery settings as Termux (step 5).
9. **Redo what lives on the tablet itself:** pair the **Bluetooth speaker** again (Settings ⚙ → Speakers), and allow
   Termux to *Display over other apps*. If the LG TV asks *Allow Wall Tablet Hub?* or the Fire Stick asks *Allow USB
   debugging?*, choose Allow / Always allow. If the Cameras tab asks you to connect Arlo, link it again there.
10. **Point your phone at the new tablet:** the phone app's *Change address* takes the new tablet's address (the hub
    shows it under Settings ⚙ → More → Your phone → *Set up a phone*). If you use Tailscale, install it on the new tablet too.
11. **Hub buttons on the home screen (Termux:Widget):** long-press the home screen → Widgets → **Termux:Widget**, and drop it
    on the screen. It lists **Restart hub** and **Update hub**: one tap each, no typing. (If the list is empty, open Termux
    once and type `bash tablet-hub/tools/keep-running.sh`.)
12. **Copy backups off the tablet (Syncthing):** in Termux type `bash tablet-hub/tools/share-backups.sh` and tap Allow when
    Android asks. That makes a **HomeHub** folder in the tablet's storage, and from then on the hub copies its nightly
    backups and room photos into it. Install **Syncthing-Fork** from F-Droid on the tablet and on your phone or computer,
    pair them (each shows a QR code or device ID), share the **HomeHub** folder, and accept it on the other side. Only
    share it with your own devices: the backups hold your keys and sign-ins.
13. **Only one tablet runs the hub.** The new tablet is the main hub: it runs schedules, cameras and "Hey Nova". If both ran
    it, your schedules would run twice and both would answer. To keep the old tablet as a bedroom screen, uninstall
    Termux, Termux:Boot, Termux:API and Hub Keeper on it once the new tablet works (its settings are already copied), then
    follow *The light bedroom screen* below.

## The light bedroom screen (for an older tablet)

`http://<main tablet's address>:8080/bedroom` is a small page of its own for a 2 GB tablet: clock, weather, scenes and one
room's lights, heat pump, fan, TV and speakers. It loads no cameras, photos or voice, and shows no doorbell pop-ups. The
main tablet does all the work, so it must be on. The exact address is in the hub under Settings ⚙ → More → Your phone → *Set up a phone*.

1. In Chrome on the old tablet open that address, then ⋮ → **Add to Home screen**. Open it from the icon and tap once for full screen.
2. Developer options → **Stay awake** on, and leave it on the charger.
3. **At night** (10 pm to 7 am unless changed) it goes black with a faint clock. The first tap only wakes it; it goes dark
   again 30 seconds after the last touch. **Dim now** does it straight away. **Settings** on that page has the room, the
   times and how bright the clock is. A web page can't turn the backlight down, so also set the tablet's own brightness low.

## The home page

- **Photos:** Settings ⚙ → Home screen → Photos. In Google Photos, open an album → **Share** → **Create link** (or
  "Copy link"), and paste that link here. Add as many albums as you like. Photos you add to those albums later appear by
  themselves (the hub checks every 3 hours) and photos you remove disappear. The pictures are saved on the tablet, so
  the slideshow keeps going if the internet drops. (Google has no official way to read albums any more, so this reads the
  album's shared page: if Google changes that page, it may need an update.)
- **Weather:** your Holman station sends its readings to Weather Underground, and the hub reads them from there.
  The pictures and the chance of rain are five forecasts put together (European, British, German, American and Canadian, through Open-Meteo); the next three hours come from the rain radar.
  **Next rain** (a tap on the few words about rain) is everything put together (`core/raincast.js`): your gauge, the stations near it, the rain radar, Rainbow, and seven weather services (those five, and the French and Japanese ones),
  asked together once every half hour: some 1,500 questions a month, free, without a key. One answer on top (is it coming, when, how hard), the chance for each of the next twelve hours, and what each of them says by itself.
  Your gauge keeps the score: a service that keeps being wrong counts for less by itself, and the page says how often it was right. It never says that anything is certain. A "might rain" card that next to none of those forecasts has rain for isn't shown.
  Settings ⚙ → More → Connections → Weather station: enter your **station ID** (wunderground.com → My Profile → My Devices,
  e.g. `IWELLI123`) and your **API key** (wunderground.com → My Profile → API Keys; free for station owners, and the
  same key your TV uses works). The hub looks every 1 to 5 minutes: more often when it's windy, so that a new top gust shows soon, and less
  when it's calm. The key may ask 1,500 times a day; the hub counts every question (`core/wucalls.js`) and stays under 1,300 in any 24 hours. A **+** behind the top gust means that part of today's readings didn't come, so it may have been stronger. The same page has **Faster updates straight
  from the console**: a console whose upload address can be changed sends to the hub, which shows it at once and passes every reading on to Weather Underground.
- **Rooms:** the buttons follow your room list (Settings ⚙ → Devices → Rooms). Put a device in a room with its
  right-hand button → *Name and room*. Devices without a room are under **No room yet**.
- **Moving widgets:** hold a widget on the home screen for half a second, drag it anywhere and let go: it stays there, and the
  others don't move. Settings ⚙ → Widgets → **Put them back in rows** undoes it. (On a phone they stay in rows.)
- **Night mode:** Settings ⚙ → Home screen → Night mode and look: when night starts and ends, and how dark the screen goes (on by
  default, 10 pm to 7 am). Touch the screen to wake it; it dims again 2 minutes after the last touch. **See how it looks** shows
  it for ten seconds. With the Home app 1.15 or newer the light behind the screen goes down too (a web page alone can only put a dark
  sheet over the picture, which looks grey). **Black, with a faint clock** is the darkest.

### Your own room photos, with the lights glowing

A room can have your own photo across the top half of its page, with the room's tiles smaller underneath. The photo is
kept with every light off, and each light's own glow is laid over it in the colour (or the effect's colours) it's playing now; tap
a light on the photo to switch it. Hold a finger on an empty part of
the photo to move the lights.

Photos are sent with an update. This project is public, so a photo of your home is never put here as it is: it comes locked,
in `drops/` (AES-256, see `core/roomdrop.js`). The first time, the room page asks for the 12-number code; the hub remembers
it, so later photos locked with the same code appear by themselves. The opened photo stays in `data/roomphotos` on the tablet.

## Cameras and the doorbell

Swipe left on the home page (or tap **Cameras** at the bottom).

- Cameras that are plugged in (Tapo and other RTSP cameras) **play live all the time** while the page is open. They show
  the camera's sharp picture, on the page and full screen: the hub receives that one all day anyway, and every screen gets the same one, so it costs the camera's Wi-Fi nothing extra.
  Being live and smooth still goes first: when the sharp one doesn't come smoothly (or a screen can't keep up with it), the small one takes over by itself, for 20 minutes or more, and the sharp one
  comes back later. On mobile data the page with all cameras uses the small one; full screen is sharp. Full screen says which at the top (1920×1080 or 640×360). The hub copies the
  camera's video without re-encoding it, so the tablet can show several at once. If a camera only sends H.265 video,
  switch it to H.264 in its app (the tablet's browser can't play H.265).
- **How live:** on the hub's tablet each picture is shown the moment it comes (`public/camworker.js`), with only as much in hand as that camera's Wi-Fi needs (`public/pace.js`): about a
  quarter of a second on good Wi-Fi. Other screens, and a tablet that can't do that, use the browser's own player, about half a second behind. Full screen says how far behind at the top; tap that line for more.
- **Arlo link:** the Cameras page has a **Link Arlo cameras** tile. It opens `/arlo-link.html`, which copies a one-tap script; run it once on my.arlo.com (signed in) and the hub takes over that session, so your cameras, live view and doorbell appear on the Cameras page. Redo it if Arlo ever signs you out.
- **Arlo:** Arlo blocks logins from anything that isn't an approved app or a real web browser, so the hub can't log in
  to Arlo itself. Instead, the Cameras tab opens **Arlo's own page** (my.arlo.com) in the hub's window, with all your
  Arlo cameras, the doorbell, live view and arm/disarm. Log in there once and Chrome remembers it. Press **◁ Back** to
  return to the hub. If Arlo is your only camera, tapping Cameras goes straight there; otherwise the camera wall has a
  green **Arlo** tile. Change this in Cam Feed → Settings → Arlo.
- **Volume:** the speaker button (bottom right on the home page, top right on the others) changes the wall tablet's own volume (through the Home app, or Termux:API without it).
- **Settings** shows only what is used. Hub Keeper, brands and other technical settings are not shown (their saved values keep working).
- **When someone rings:** the chime goes for 10 seconds and the live picture closes 20 seconds after it starts (**Keep watching** holds it for three minutes). The speaker button sets how loud everything is, and separately the doorbell, timers and alarms, messages, and Nova's voice.
- **When a timer or an alarm goes off:** ten chimes take turns, one each time, all year round (`core/tunes.js`). The doorbell always keeps its own ding dong, so you know somebody is at the door.
- **The rain map and its cards:** the free radar of New Zealand (MetService's, by way of RainViewer) is new only once an hour, so up to now the rain is moved on by the way it went. What it shows is held against the rain gauges at home and in the towns round it (`core/gauges.js`): rain that doesn't get down to those isn't announced, is thin on the map, and the gauges are on the map too.
- **Rainbow.ai as a second look (on trial):** with a key of your own under Settings → More → Connections → Rainbow rain, the hub asks it every ten minutes how the rain at home goes (`core/rainbow.js`). That answer can back up what the radar half sees, but never takes back a warning. The rain cards go by its radar pictures (one square every ten minutes while there's rain about, once an hour when it's dry), checked against the gauges; without them they go by the hourly radar as before. Settings keep the score of the new way and the old one against the gauge at home. Its radar pictures (new every ten minutes) are on the live rain map when it has live radar for here and they are newer than the hourly ones; the map says whose picture it is and from when. Never more than 9,999 questions in any 31 days: the answer for home first, the map out of a purse of its own.
- **Lightning is coming:** every twenty seconds the weather satellite over the Pacific (NOAA's GOES-18, free for everyone) puts out the flashes it has seen. The hub follows the storms in them (`core/lightning.js`) and puts a card up when one is on its way here, when it is close, and when it has passed. A flash or two on their own are no storm. Around sunset the sun on the sea looks the same as lightning to the satellite, so then it only counts where the radar has hard rain too. The bell on Live maps → Lightning turns it off.
- **Arlo doorbell rings:** once Arlo is linked, a press chimes straight away, shows the last picture, then the live view. If the browser won't
  make a sound yet, the hub plays the chime itself. Cam Feed → Settings → **Test the doorbell**.
- Choose which cameras are on the wall, and their order: Settings ⚙ → Cameras.

### Watch for a truck or car

**Cam Feed**, the app (swipe up → **Cam Feed**), has everything about the cameras in four tabs: **Live**, **Recordings**, **Truck** and **Settings**. It opens at the recordings. Swiping left from the home page shows the cameras only, without tabs.

**Recordings** is what every camera saw move, day and night: people, bikes (scooters, motorbikes and bicycles; whoever rides one is under people as well), cars (utes, vans and trucks too) and animals, each on a button of its own. A recording with somebody on foot and a car in it is under both. A car only counts when it is seen to drive: not one that stands there while people walk past it, nor does an insect on the lens count, or a bush with the shape of somebody: that one stands there in the recordings of other hours as well. Nobody the hub knows in it, only a bush in the wind, rain or a light: then it isn't in the list. It isn't deleted for that either: **Settings** in Cam Feed has them under **Only movement**, in case somebody was missed. One that just came in is in the list as soon as it's known what it is: when Arlo itself says so at once, and else after a quick first look, a camera on the home Wi-Fi even while it's still recording. Who is plain to see is there a second or so later, and all of it is gone through after that; what was recorded before and is gone through once more waits meanwhile. **Settings** says for each camera how long it takes; one that can't be looked at is in the list as well, so nothing gets lost. An Arlo's recording that didn't come through is fetched again later. Filed wrongly? The three dots, **Belongs under**: that stays. Of a camera on the home Wi-Fi, rain and leaves in which nothing went anywhere go after two days.

- **Search**: type who or what, and if you like where and when: *courier*, *dog last night*, *red car garage*. Nova can do it too: "when did the courier come?"
- The three dots: the other cameras that saw something at the same moment, **Not it** (for the truck), a brighter picture, that camera live now, delete, and on a phone saving the picture or the film. From a live camera the button at the top goes to its recordings.
- **Your dog** (Cam Feed → Settings): type in its name and it's shown by that name, in the list, in a search and in Nova's answers. The name is only kept in the hub's own settings. Every dog gets it, also a neighbour's, because a camera can't always tell two dogs apart and at night
  sees no colours: for another dog there is **Not …** behind the three dots, and **That's …** the other way round. With the breed and colour filled in, Google can tell some of them apart when it looks at a recording (it's told what the dog looks like, not its name). Code: `core/pets.js`, `core/eye/which.js`.
- The speaker: sound on or off. Only an Arlo records sound, and only with its microphone on (Arlo app: Devices, the camera, Settings, Audio Settings); very quiet ones are made louder. Greyed out means there is no sound in that recording. **Settings** in Cam Feed says for each Arlo whether the newest one came with sound.

At the top the day, from midnight to midnight: today and the six days before it, then what you kept with the star and the truck you look out for. Then the whole day, the daytime or the night, and one camera or all. On the tablet the line at the bottom has a row for each camera: slide a finger along it and let go to play; where it is hatched, nothing was recorded. Pull the bar, or a finger sideways over the
picture, to go through a recording; tap twice, pinch or press the magnifying glass to zoom in. Seven days are kept and then the oldest goes by itself (sooner when the tablet fills up); the star keeps one for good. A camera on the home Wi-Fi is
recorded by the hub, from four seconds before something moves until five after; an Arlo records by itself and the hub fetches it. The tablet sees by itself what it was
(`core/eye.js`, `core/eye/`, `tools/eye/`; no internet needed). Google (the same key as Nova) only adds the words, many recordings in one question and sixty questions a day at the most, so that its free allowance is left for the truck and for Nova. Pictures from a bedroom or another room inside are never sent. It is all in `data/nights/`, on the tablet only. Code: `core/nights.js`, `public/nights.js`.

Show the hub a photo of a car or truck, and it tells you when one like it drives past: **Cam Feed → Truck → Choose a photo**. Easiest on the phone the photo is on (a screenshot is fine). It needs Nova's free Gemini key.

- **Tapo cameras** are watched all the time. The hub sees it while it is still going past, usually within a few seconds. Point the camera at the road. With motion tracking on, the hub looks at whole pictures while the camera turns after something. It can only see what the camera is looking at, so one that stands still, facing the road, is surest (and patrol mode is not). No SD card needed.
- **Arlo cameras** are asleep until something moves near them. The hub goes through each recording as soon as Arlo has it, usually within a minute or so. What they recorded in the last two days is gone through once too.
- **Until 9 pm** a card with its picture comes up on the hub, and it is said aloud. **From 9 pm to 7 am** the Nanoleaf you choose flashes red and white for three seconds, also when it is off, and is then just as it was. The card waits for the morning.
- **Test it all** tries each part for real: the cameras, Google, the card, the voice and the lights.
- Tap a picture to see its film. **Not it** teaches the hub that this is another one; **That's it** helps it to know it from that camera.

It looks on the cameras at the road (called doorbell, front, lawn, garage, drive, street or gate) until you choose others. Google is first asked only what is there, without being told what is looked for. No vehicle (a bush in the wind, somebody on foot), or one that is parked: no alert, and the photo isn't even compared. Whether it drives is measured from where it is in the pictures. Only then is it compared with your photo, and both answers have to fit. Spots where leaves keep moving in the wind are learnt and don't count as something driving past.

The hub first looks by itself whether there is a vehicle at all, and whether it could be yours by its colour: only then is Google asked. Google's free questions are counted by the day and come back at about 9 pm (New Zealand, in summer). When they are used up, what could be yours is kept and checked then.

A Tapo camera gives one stream at a time: its big picture, for the recordings and the screens together. When its Wi-Fi can't keep up with that, the small one, also for both. So the live picture never has to share the camera's Wi-Fi with the recording.

Live video of a camera on a battery (Arlo) is what uses its battery. So it pauses after five minutes without a touch, and at once when the page is out of sight; a tap goes on. Recordings cost no extra battery: the hub fetches what Arlo has recorded anyway.

It compares looks, not number plates, so another one of the same kind can set it off. Pictures of vehicles going past are sent to Google to be compared, and aren't kept. The photo, and the pictures and films of the one you look for, stay on the tablet.

## Calendar and shopping list (Google)

The **Calendar** page shows the next two weeks from the calendars you choose (yours, the family's, holidays) and lets you
add and delete events. The **Shopping** page is a list in **Google Tasks**: the same list shows on your phone in the
Google Tasks app (or in Gmail / Google Calendar → Tasks), and changes on either side show up on the other within a minute.

The **Email** page shows your Gmail inbox (read only: the hub can't send, delete or change anything). New mail pops up as a
banner on the hub within a minute; tap it to read the message. For this, turn on the **Gmail API** in the same Google Cloud
project, then Settings → More → Connections → Google → **Allow Gmail** (one extra sign-in) on the tablet.

It needs your own free Google "app" so the hub can sign in. One-time setup, about 10 minutes, easiest on a computer:

1. Go to **console.cloud.google.com**, sign in, and create a project called "Home hub".
2. Search (top bar) for **Google Calendar API** → **Enable**, then **Google Tasks API** → **Enable**.
3. Open **Google Auth Platform** (older screens: *APIs & Services → OAuth consent screen*) → **Get started**:
   app name "Home hub", your email as support email → Next → Audience **External** → Next → your email as contact →
   Next → agree → **Create**.
4. Still in Google Auth Platform → **Audience**: under *Test users* add your own Google address. Then press
   **Publish app** → Confirm (it should say *In production*). Without that, Google logs the hub out every 7 days.
5. Google Auth Platform → **Clients** → **Create client** (older screens: *Credentials → Create credentials → OAuth
   client ID*), type **Desktop app**, name "Home hub tablet" → Create. Copy the **Client ID** and **Client secret**.
6. Paste both codes into the hub: easiest from the Mac itself. Open `http://<tablet-address>:8080` in its browser (the address is in Settings ⚙ → More → Your phone → *Set up a phone*), go to Settings ⚙ → Google, paste both and tap **Save codes**. Then, **on the tablet**, Settings ⚙ → More → Connections → Google → **Sign in with Google**. It opens a Chrome
   window (do this before pinning the tablet, or unpin it first: a pinned tablet can't open another window). Choose your account. Google warns *"Google hasn't verified
   this app"*: that's expected, because it's your own app. Tap **Advanced → Go to Home hub** and allow access. Chrome then
   shows *Signed in ✓*; switch back to the hub.
7. Choose which calendars to show and the name of the shopping list (default "Shopping"; the hub makes it if it doesn't
   exist).

## Lights from the home screen

Widgets and the menus they open take the colours of the day's theme: a green dot is on, a red dot is off (its colour dimmed), all red with a lock is blocked. A colour picked for one in Settings stays.
Tap a widget with lights: a small pop-up beside it has a dimmer, On and Off (plugs and scenes switch straight away). Swipe in from the right
edge for every light in the house, by room, each with a dimmer and a switch, and All lights at the top.

## Family map

Swipe up → **Family** (or a widget) opens Google Maps with everyone who shares their location with the account signed in there. Google does the
tracking: each phone turns on *Location sharing* in Google Maps, nothing else is installed. A phone without mobile data or Wi-Fi shows its last
known place. Steps: Settings ⚙ → More → Your phone → *Family map*. Anyone at the tablet can see it.

## Kids' bikes

Swipe up → **Kids' bikes** (or a widget) opens Google's **Find Hub** app, which shows every tag on a bike or scooter by name. The tags must work with
Google's Find Hub. Google lets no other app show where they are, so it isn't on the hub's own pages. It shows where a tag was last seen near somebody's
Android phone, not where it is this second. Add tags in Find Hub, with *Find your offline devices* on *With network everywhere*. Press and hold the button to
give it another name.

## Music (Spotify) and YouTube

Say "Hey Nova, play Shake It Off", "play some Taylor Swift" or "play my chill playlist" and it plays in the Spotify app on the tablet, with a now-playing card on the Home page and a Music tab (pause, skip, volume). "Pause", "skip", "louder" and "what's playing" work too. "Play baby shark on YouTube" opens it in the YouTube tab, which also has its own search.

Spotify needs: **Spotify Premium**, the **Spotify app installed and signed in on the tablet**, and a free Spotify developer app (one-off): at developer.spotify.com/dashboard create an app with redirect URI `http://127.0.0.1:8080/oauth/spotify` and Web API ticked, paste its Client ID under Settings → Music, then tap Sign in with Spotify. The hub controls the Spotify app through Spotify's Web API (Spotify Connect), which is more dependable than playing audio inside the browser (Spotify's own web player doesn't work on Android browsers). If the app is asleep the hub tries to start it. YouTube needs nothing: it uses YouTube's own embedded player, so a few videos that forbid embedding open in the YouTube app instead. Code: `core/media.js`, `public/media.js`.

### Speakers, Netflix and TVs

- **Bluetooth speaker:** Settings → Speakers → *Pair or connect a speaker* opens Android's Bluetooth screen. Once paired, everything the tablet plays comes out of the speaker. This (and the app tiles below) needs Termux to be allowed over other apps: Android Settings → Apps → Termux → *Display over other apps* → allow.
- **Speakers and TVs with Spotify or Chromecast built in** show up in Spotify's device list once opened: "Hey Nova, play Abba on the living room TV", or *Play on* in the Music tab.
- **Apps stay inside the hub where they can:** in the app drawer, YouTube and Music open the hub's own YouTube and Music pages, and Google and Maps (with a search box) open inside the hub with a *Back to Home* button. Netflix, Prime Video and Disney+ can't run inside a web page (they protect their video), so they open the real app; press Back to return to the hub.
- **Netflix, Prime Video, Disney+** are tiles in the app drawer. Pick *This tablet* or a Samsung/Roku TV, and the hub opens the app on that TV (then use the remote buttons in the TV's tile). "Hey Nova, open Netflix on the living room TV" does the same. Netflix stopped letting phones and tablets cast to most TVs in late 2025, so it can't play from the tablet to a TV; YouTube still casts from the YouTube app's own cast icon. Chromecast / Google TV: open Netflix with its own remote.
- **A show by name:** "Hey Nova, play Stranger Things on Netflix". The hub switches the TV on, opens Netflix, and you pick the show with the remote.
- Opening apps on a Samsung TV is best effort (Samsung's app ids differ between models).

### LG TV and Fire TV

- **LG (webOS, 2014 or newer):** found automatically. The first time you press a button in its tile, or say "open Netflix on the TV", the TV shows **Allow Wall Tablet Hub?**: choose Allow with the LG remote (once). Then power off, volume, mute, the arrow/OK/back/home buttons, input (HDMI 1, 2…) and apps (Netflix, YouTube, Prime Video, Disney+, Spotify) all work. To switch it *on* from the hub, turn on TV Settings → General → Devices → External Devices → TV On With Mobile → *Turn on via Wi-Fi*, and let the hub see the TV on once so it learns its address.
- **Fire TV / Fire Stick:** controlled with `adb` over Wi-Fi (installed with the hub; an older hub installs it itself the first time, about a minute). On the Fire TV: Settings → My Fire TV → About → select the device name 7 times, then Settings → My Fire TV → Developer options → **ADB debugging ON**. The first time, the TV asks "Allow USB debugging?": choose **Always allow**. Then wake/sleep, the remote buttons and opening apps work. Volume only works if the stick controls the TV by HDMI-CEC.
- "Hey Nova, open Netflix on the TV" picks the real TV over a stick; say "on the Fire Stick" for the stick.

## Setting up particular devices

- **Tapo plugs and bulbs:** tap any Tapo tile and enter the email and password you use in the Tapo app. You only do this once; every Tapo device then works. The password is turned into a login key on the tablet and isn't saved.
- **Tapo cameras:** these use a separate *camera account*. In the Tapo app: camera → ⚙ → Advanced settings → Camera Account. Then here: Cam Feed → Settings → **+ Add a camera**. The hub looks for it; tap **Add**. It tries the account of a Tapo camera you already have, and otherwise asks for this one's. All cameras are shown evenly; tap one for full screen.
- **Nanoleaf:** tap the tile, hold the power button on the Nanoleaf controller for 5–7 seconds until the lights flash, then tap **Pair**.
- **Arlo:** nothing to set up in the hub. Tap **Cameras** and log in on Arlo's page once (see *Cameras and the doorbell*).
- **Sensibo:** log in at home.sensibo.com, open the menu → **Account** → **API**, create a key and copy it.
  Then Settings ⚙ → Devices → Add a device → **Connect Sensibo** and paste it. Each Sensibo gets a tile under *Heating and cooling*.
- **eero, Wi-Fi groups and internet blocking:** Settings ⚙ → Devices → Add a device → **Connect eero**. Enter the email or phone number of your eero account, then the code eero sends you. Then go to **Wi-Fi groups** → **New group**, name it (e.g. "Sam"), tick their phone and Mac, and save. The group gets a tile under **Internet** in Rooms: tap it to switch their internet **off** or **on**. "Off" uses eero's real block: the devices are thrown off your Wi-Fi and can't join again until you switch it back on (where eero won't block one, it is paused: on the Wi-Fi, without internet). This also goes through eero's cloud (no official API).
  - **Schedules:** open a group's window (its right-hand button) → **Add a schedule**, e.g. internet off at 8pm Sunday to Thursday, and a second one to switch it back on at 7am.
  - **Keep the kids out:** set a Settings PIN (step 7). Then switching a group's internet on or off, and adding or changing its schedules, need the PIN. By voice, "pause the internet for Sam" still works (after a yes), and "unblock the PS5" or "turn Sam's internet back on" puts the PIN pad on the screen: it happens once the PIN is right, and not otherwise. Schedules still run by themselves.
  - The Profiles you made in the eero app are **not** shown, so you start from scratch. To show them as tiles too: Wi-Fi groups → **Show eero profiles too**. Hiding them changes nothing in the eero app.
  - You can block smart devices from the internet in the same way: they keep working from the hub. Don't do this to Arlo cameras, or to anything that needs its app or cloud.
- **Philips Hue:** tap the bridge tile, press the round button on top of the bridge, then tap **Pair**. Each Hue light appears in its Hue room.
- **Cameras:** tap the camera tile and enter the camera's username and password. On Tapo, first create a *Camera Account* in the Tapo app (camera settings → Advanced settings). If it still can't connect, paste the camera's RTSP address.
- **Samsung TV:** the first time you press a button, the TV asks whether to allow *Wall Tablet Hub*. Choose Allow. To switch the TV *on* from the hub, turn on *Power On with Mobile* in the TV's network settings.
- **Rooms:** tap a device's right-hand button → *Name and room*. Edit the room list in Settings ⚙ → Devices.
- **Something's missing?** Settings ⚙ → Devices → **Look for new devices**. Check that the device is on the same Wi-Fi as the tablet (not a guest network). Look under *Other things on your Wi-Fi* at the bottom of Rooms → Everything.

## Schedules

- **Lights:** Settings ⚙ → **Schedules** → **+ New light schedule**. On one page: tick the lights, give each one its own effect or
  colour and its brightness, set when they go on and off and on which days (or *Only when I tap it*), and name it. **Try it now** shows it on the
  real lights while you choose, and puts them back afterwards. Each one has On and Off buttons in the list, and Nova can turn it on by name.
- **Other timers** switch the internet, the heat pump or a plug on or off, at a time on chosen days. With no days ticked it happens
  once. All of it runs on the tablet, so it has to be on (it's on the wall, so it is).

## The lights panel

Swipe in from the right edge. Every light's tile plays what that light is playing (`core/film.js` works it out from the effect, `public/live.js` draws it). It
isn't in step with the light to the second: lights don't tell which colour they have at a moment. Tap a light's icon for its colours and effects.

## Effect Lab: make your own effects

Menu ☰ → **Effect Lab**. A tab for each Nanoleaf, one for the Tapo strips and one for the other lights. On the left the light as it hangs, playing what it plays,
with its brightness and a heart for favourites; on the right everything it can play as moving pictures: *Christmas, Calm, Nature, Lively, Party*, its own, and yours. One tap plays it.
**Make my own version** opens any of them to change; **+ Make your own** starts a new one. Pick a movement and colours (or a ready-made set of colours), and how fast, how wide,
how much still glows in the dark parts and which way round. **Paint it yourself** colours a Nanoleaf panel by panel, or a strip in sixteen parts, with a finger; after that it can stay still, go round, shimmer or breathe.
While **On the wall** is on, the real lights follow every change.

Nanoleaf and Tapo strips have movements of their own, because they work differently: a Nanoleaf has a colour for every panel (and other movements for rings than for a zigzag of triangles), a strip has colours that run along it.
What you save is in the effects of those lights from then on: one for strips is made once, and is in the list of every strip.
How everything moves is in `public/effects.js` (for the lights and the screen alike), the ready-made ones are in `core/designs.js` (Nanoleaf) and `adapters/tapo-effects.js` (strips), what the Lab shows of a light comes from
`core/lab.js`, and `public/glow.js` draws it. The first time a strip is asked to show different colours along it, the hub asks what you see: strips
don't say which way they take that.

## Automations: "when this happens, do that"

Settings ⚙ → **Automations**. Give it a name, choose what starts it (*the doorbell rings*, *a camera sees motion*, *a device
turns on*, *a device turns off*) and what it does (*turn on*, *turn off*, *pause* a TV or speaker, or *run a scene*; add more
steps with **+ Another step**). Tick *Only at night* to limit it to the night dimming hours. **Try it** runs the steps
straight away. Each automation runs at most once a minute. Example: when the doorbell rings, turn on the porch light and
pause the lounge TV. The doorbell and motion come from Arlo; Tapo cameras don't tell the hub about motion yet.

## Family message board

The home screen has **+ Note** under the scenes: write a note ("Gone to netball, back at 5"), add who it's from if you
like, and it stays on the wall until someone taps its ×. Up to 12 notes are kept; the newest six show.

A note is as big as its words need, up to the whole screen. On the tablet, drag it to move it, pull its edge to make it bigger or smaller
(the words grow and shrink along, always centred), and tap it to change it. It stays where you put it, after a restart too. After you've
sized one by hand it keeps that size when its words change, unless they no longer fit; **Size it to the words again** undoes that. A love
note becomes a heart. The hub works that out itself from the words, so nothing leaves the house. For any other shape, or if it guesses
wrong, pick one when you write the note or tap it later: **Note**, **Heart**, **Speech**, **Cloud**, **Star**, **Flower**, **Sun**,
**House**, **Balloon** or **Cat**.

**Photo notes.** On the wall tablet, **+ Note** → **Add a photo** opens the front camera: tap the round button, it counts 3, 2, 1, then **Use
this photo** or **Take another**. Pick a shape to put the photo in it (**Heart**, **Star**, **Cat**, …): the hub finds the heads and moves and
zooms the photo so that they are all inside, with nobody there it takes the middle. **Whole** keeps the photo as it is. Add words if you like
and put it up. It moves, resizes and changes like any other note. The camera is on only while you see its picture: it goes off once the photo
is taken, when you close it, and by itself after a minute without a touch. The photo is kept on the tablet only (`data/notephotos/`), and is
deleted the moment its note is closed with the ×. One that never became a note is never saved. It isn't in the settings backups or the HomeHub
folder. The heads are found on the tablet itself (where, not whose), and their places are kept with the note, gone with it too. Code:
`public/selfie.js`, `public/photoshape.js`, `public/face/`, `public/notes.js`, `core/notes.js`.

## Lists

For anything you add to over days or weeks. Say "Hey Nova, create a list called camping" and it opens on the screen; then "add the tent to the
camping list", "tick off the tent on the camping list", "show the camping list", "delete the camping list". Or tap **Lists** under
the shopping list on the home screen. A list can be renamed, and a deleted one brought back with **Undo** or "bring back the camping list". Lists
are kept on the hub itself, so they need no Google account, and every screen and phone using the hub shows the same ones.

## Talking to it: "Hey Nova"

The wall tablet listens for its name. Say **"Hey Nova"** and then what you want, in one go or after a short pause:

> "Hey Nova, turn on the living room lights" · "Hey Nova… dim the lounge to 30" · "Twinkly rainbow" ·
> "make the lounge warm white" · "heat pump to 21" · "make it warmer" · "turn the heat pump off in an hour" ·
> "run movie night" · "louder" · "pause the TV" · "turn the telly down" · "pause the internet for the kids" · "resume internet for the kids" ·
> "add milk and eggs to the shopping list" · "tick off milk" · "what's on the shopping list" ·
> "what's on tomorrow?" · "add dentist on Friday at 3" · "what's the temperature outside?" · "is the porch light on?"

It also does several things at once ("living room lights to red at 10%"), later ("make the lamp blue in 5 minutes"), and:

- **Internet:** "block the PS5", "block the kids at 8pm", "what's blocked?", "unblock the Chromebook" (PIN pad). A console or phone can't be switched off from the hub; "turn off the PS5" stops its internet, and Nova says so.
- **Several, all but one, for a while, every day:** "lamp off and heat pump on", "all the lights except the lamp", "heater on for 20 minutes", "turn off the lights every night at 10" (saved as a schedule).
- **Calendar and shopping:** "add dentist on Friday at 3pm", "what's on tomorrow?", "do we need milk?", "take eggs off the list", "clear the shopping list" (asks first). With Gemini also "move the dentist to Monday" and "add a birthday every year".
- **She remembers:** tell her who is who and anything worth knowing ("remember that Mia is allergic to nuts"). She also keeps what you talk about with her, for about a year, only on the
  tablet (`data/nova-talk.json`, `core/memory.js`): "what did I say about the boat?", "that recipe from last week". Passwords are never kept. Settings → Nova shows it all, with **Forget**.
- **No false alarms:** she has her own ear for "Hey Nova", on the tablet itself, that knows nothing but those two words. When it's sure, she wakes at
  once. Half sure? Then the online speech service (the Deepgram key) must have heard her name in the same two seconds, or she stays quiet. And if it
  plainly heard people or a TV talking about something else, she goes back to sleep by herself. Settings → Nova → **Does she know your voice?**: say
  it five times and see how well she hears you. **False alarms** lists each time she woke, why, and what was said next. (With another name than Nova
  the tablet's speech recogniser does the listening, which is less precise.)
- **When she's done, she's done:** after switching or setting something she says so and stops listening at once (say "Hey Nova" for the next thing). If she asks you something, or you're having a chat, she listens a few seconds longer.
- **Reminders and alarms:** "remind me to ring the bank tomorrow at 9", "put the bins out every Tuesday at 7pm" (start with "remind me to"), "wake me at 6:30 on weekdays". An alarm rings until you say "stop" or "snooze". They're listed under Schedules & scenes.
- **Your day:** "good morning" (weather, calendar, reminders, emails), "good night" (runs a scene called Good night or Bedtime, or offers to turn off what's on), "is anything still on?"
- **Email, messages, family:** "any new emails?", "read my messages", "tell everyone dinner is ready" (spoken on every open screen), "leave a note that dinner is in the oven".
- **Extra time:** "give the kids another half hour" (PIN pad; blocked again by itself afterwards).
- **Again and back:** "turn it off", "undo that", "say that again". Sums, conversions, a coin toss and "how many sleeps until Christmas" work without the internet; anything else needs Gemini.

You don't need the exact names, or to set up nicknames: "the lounge nanoleaf", "nanoleaf lounge", "the bedroom strip", "the monitor" and "make it 21 in here" all work from the room, the make and what the thing is.

A question never switches anything.
- **Fans, cameras, pages:** "Dyson speed 7", "make the fan swing", "who's at the door?", "open the calendar".

If a light or plug doesn't switch, Nova tries once more and then tells you.

A bubble at the bottom of the screen shows what it heard and what it did, and it says the answer out loud. Say
"what can I say" for help, or look at Settings ⚙ → **Assistant** → *Things you can say*, which uses your own device names.

- **It's free, private and works without the internet.** The speech recogniser (Vosk, by Alpha Cephei) runs inside
  the dashboard on the tablet. Your voice is never sent anywhere, and there's no account or API key.
  It only understands commands like the ones above, so it isn't a chatbot.
- **Choose its name** in Settings ⚙ → Nova → Keys and set-up. A name of two or three syllables that isn't an everyday word works
  best: Nova, Jarvis, Bruno, Luna. If the recogniser doesn't know your name, it tells you so you can choose another.
- **The speech model** (about 40 MB) is downloaded when you install. If that didn't work, press **Download** in
  Settings ⚙ → Assistant. It stays on the tablet.
- **It uses your names.** Say devices, rooms and scenes the way they're named in the hub. If a name is odd
  ("Twinkly_Tree", "Strip 2"), rename it, or tell Nova what you call it ("remember the big light is the lounge ceiling").
  Nicknames saved in Settings before 2 January 2027 keep working; the page for them is gone.
- Rooms work too: "turn off the kitchen" switches the kitchen's lights, plugs, TV and speakers; "kitchen lights"
  only the lights. "Everything off" and "outside lights on" work as well.
- **Before it turns off anyone's internet or disarms the cameras** it asks "Say yes or no", and listens for your answer
  without needing the name again. You can also tap Yes/No.
- **Only the wall tablet listens.** *Listen for "Hey Nova"* in Settings ⚙ → Assistant turns listening off and on, and it pauses itself
  while the doorbell is showing. The tablet counts as "the wall tablet" because it opens `http://localhost:8080`;
  to make another screen listen, turn on *This screen is the wall tablet* in Settings ⚙ → Assistant on that screen.
- **On your phone,** tap **Talk** and then the microphone (in Chrome), or type, or use your keyboard's microphone key.
- **Not hearing you?** Check that the browser may use the microphone (step 5 above). Settings ⚙ → Assistant shows the listening status
  and the last thing it heard. The *Try it* box there lets you type a command to test what it understands.
  The tablet's microphone works best within 3–4 metres. In a noisy room, say the name a little louder.

**Optional: Claude.** Earlier versions of the hub used Claude (Anthropic's AI, a paid API) for free-form requests. If a
Claude key was already saved, the Talk window still uses it and Settings ⚙ → Assistant has a *Remove key* button.
Without a key, everything above stays free.

## Updating

The hub checks GitHub every 10 seconds (one small web request, no extra programs). Changes to the screens (anything
under `public/`) go live straight away with no restart: open screens refresh themselves. Changes to the hub's own code
restart it in about a second. You can also use Settings ⚙ → **Update now** (at the top).

## Keeping it running (one-time Android settings)

The hub runs under a small supervisor (`start.sh`) that restarts it if it stops, restarts it if it hangs, keeps the
tablet awake with a wake lock, and starts at boot (Termux:Boot) and whenever Termux is opened. Android can still kill
Termux to save battery, so do these once:

1. Settings → Apps → **Termux** → Battery → **Unrestricted** (not "Optimised"). Do the same for **Termux:Boot**.
2. Open **Termux:Boot** once so Android lets it start at boot.
3. Keep the Termux notification ("wake lock held"). Don't swipe it away or "force stop" Termux.
4. In the Recent Apps view, long-press the Termux card and choose **Lock** (or the pin icon), so it isn't cleared.
5. Android 12 and newer: Settings → Developer options → **Disable child process restrictions** (Android 14 and newer) or run
   `adb shell settings put global settings_enable_monitor_phantom_procs false` once from a computer.
6. Keep the tablet on its charger and set Wi-Fi to stay on while asleep (Wi-Fi → Advanced).

## Settings backups

Every night (and a few minutes after the hub starts, if there's no copy yet that day) the hub keeps a copy of its settings:
devices, rooms, scenes, automations, notes, keys and sign-ins. The newest 7 are kept on the tablet. Settings ⚙ → **More** →
*Settings backups* lists them: **Download** saves one to the device you're using (keep it private: it holds your keys),
**Restore** puts the settings back to that day and restarts the hub (the settings it replaced are kept as
`data/backups/before-restore.json`). With a Settings PIN set, both ask for it. Room photos and photo notes aren't in the copies: after a **Restore**, a photo note that has since been closed comes back as its words only.

## Privacy and security

Your devices are controlled over your home network. Anyone on your Wi-Fi can open the dashboard, the same as
with most smart home apps. Saved settings, pairing keys and login tokens (Google, Arlo, eero, Sensibo, Weather
Underground and any Claude keys) are kept in `data/store.json` on the tablet and are never sent to the dashboard; passwords
aren't saved. Album photos are saved in `data/photos/`, photo notes in `data/notephotos/` until their note is closed. The hub talks to these online services only if you connect
them: Google (calendar, tasks, your shared albums), Weather Underground, Arlo, eero and Sensibo. "Hey Nova" is listened
for on the tablet itself. Only when her ear thinks it heard her name do the last two seconds or so go to the online speech service (if you've saved a
Deepgram key) to check, and what you then say to her goes to Gemini (if you've saved that key). Without those keys no sound leaves the
tablet. The microphone is only used on the screen set as the wall tablet, and can be turned off with
*Listen for "Hey Nova"* in Settings ⚙ → Assistant. Only if you've saved a Claude key does the Talk window send typed requests, with a list of your devices,
scenes, calendar and shopping list, to Claude.

## For developers

```
npm install
npm test                 # unit tests + end-to-end test against simulated devices (needs root on Linux)
sudo node simulator/run.js
HUB_DISCOVERY_TARGET=127.0.0.1 HUB_LOCAL_IP=127.0.0.1 node server.js
```

- `discovery/`: finds devices with brand broadcasts, SSDP/UPnP, mDNS, ONVIF, and a sweep of the local /24 subnet that checks well-known ports.
- `adapters/`: one file per brand, each with the same parts: `discover` / `probe` / `refresh` / `action`. To add a brand, copy one and add it to `adapters/index.js`.
- `core/automation.js`: scenes and schedules. `core/assistant.js`: the optional Claude assistant (only if a key was saved).
- Voice: `core/intents.js` turns a sentence into an intent using the home's own device, room and scene names (pure, unit-tested in `test/intents.test.js`).
  `core/voice.js` carries it out, asks for confirmation, keeps the settings, serves the word list (`/api/voice/vocab`,
  filtered to the words the speech model knows, read from the model's `Gr.fst`) and downloads the model.
  "Hey Nova" is noticed by `public/ear/`: a small speech network in WebAssembly, in a Web Worker (how it was made and how to
  make it again: `tools/ear/README.md`). `public/voice.js` decides what to do with how sure it is. For commands without the online service, and
  for any other wake name, it runs vosk-browser (`public/vendor/vosk.js`, Apache 2.0) on the microphone with a word-list grammar. Free-form words (shopping items, event titles) are re-recognised from the
  last few seconds of audio without the grammar. The model is `data/models/en-us.tar.gz` (vosk-model-small-en-us-0.15;
  `HUB_VOICE_MODEL_URL` overrides the download address). In the browser console, `HUB_VOICE_DEBUG = true` logs each sentence it hears.
- `core/weather.js` (Weather Underground), `core/photos.js` (shared album slideshow), `core/google.js` (Calendar + Tasks with OAuth/PKCE), `core/live.js` (ffmpeg → HLS live video, stopped when nobody watches).
- `adapters/arlo.js`: Arlo cloud, live view (`startStream`) and doorbell/motion events over Arlo's MQTT service.
- `public/`: the dashboard, in plain JavaScript (no build step). `public/vendor/hls.min.js` is hls.js (Apache 2.0); licences are in `public/vendor/*.NOTICE.txt`.
- The simulator also fakes Weather Underground, a shared album, Google sign-in/Calendar/Tasks, Arlo's event service and a camera stream.

## How updates stay safe

The hub looks for changes on `main` every 15 minutes, and every 30 seconds for two hours after an update or a tap on *Check for
updates now* (`core/updatepace.js`). It updates itself, but never installs a version that doesn't start:

1. When `main` changes, it waits until `main` has been quiet for 2 minutes (a burst of merges causes one restart).
2. It downloads the new version and starts it in a scratch folder on a spare port (`HUB_BOOT_CHECK=1`: empty data, no device or network activity). It must answer `/health`.
3. Only then does it switch over and restart. If the check fails, the running version keeps serving, the bad commit is remembered in `.bad-sha`, and **Update now** in Settings says why.
4. The start script (`tools/start.sh`) restarts a crashed hub within seconds. Three quick crashes in a row roll back to the last known good commit (`.good-sha`, or the previous commit if none is recorded).
5. Startup migrations run inside `safely(...)` so a bad migration can't stop the hub booting. CI (`.github/workflows/ci.yml`) runs the tests on every PR.

### The front door

`tools/front.js` answers on port 8080 and passes everything to the hub, which listens on 8081 (set up by `tools/start.sh`). While the hub restarts for an update, API calls are held for up to 25 s and pages show "Updating…" and reload themselves, so the browser never shows "can't be reached". If a rolled-back version has no front door, `start.sh` runs the hub directly on 8080 as before.

- **Arlo sign-in**: the hub signs in to Arlo itself using `bin/tlshelper-linux-arm64` (source in `tools/tlshelper`, a Go helper whose TLS handshake looks like Chrome, because Arlo's login is behind Cloudflare). It saves the email and password (base64, in data/) and signs back in before the session runs out.
