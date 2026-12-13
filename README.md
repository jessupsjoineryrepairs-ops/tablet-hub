# Wall Tablet Hub

Turns an old Android tablet into a smart home hub that hangs on the wall. It finds the devices on
your Wi-Fi by itself and controls them directly over your home network, the same way the Twinkly
app does. No extra box, no account, no cloud.

- **Dashboard** on the tablet: big buttons by room, tap to switch on/off, press and hold (or ⋯) for brightness, colour, effects, volume, TV remote and camera view.
- **From your phone too:** open `http://<tablet-address>:8080` on any phone on the same Wi-Fi (Settings shows the address).
- **Dims itself at night**, rescans for new devices every 15 minutes, and starts by itself when the tablet turns on.

## What it can control

| Type | Brands that work locally |
|---|---|
| Lights | **Twinkly** (on/off, brightness, colour, saved effects), **Nanoleaf** (incl. effects), **Tapo bulbs and light strips**, Philips Hue, WiZ, LIFX, Govee*, Yeelight*, WLED, Shelly, Tasmota, TP-Link Kasa |
| Plugs and switches | **Tapo plugs** (P100/P105/P110 with power use), TP-Link Kasa old and new (incl. power strips), Shelly, Tasmota, WiZ |
| Heat pumps / air con | **Sensibo** (on/off, mode, temperature, fan, swing, "off in…" timer, room temperature and humidity; uses Sensibo's official online API with an API key) |
| Speakers | Sonos, Google/Nest speakers, Chromecast |
| TVs | Samsung (2016+), Roku and Roku TVs, Chromecast / Google TV |
| Cameras | **Arlo** (latest picture, battery, last motion, arm/disarm, button to open the Arlo app for live video; needs your Arlo login), any camera with RTSP or an HTTP snapshot: Tapo, Reolink, Eufy (RTSP on), Hikvision, Dahua/Amcrest, most ONVIF cameras |

\* Govee and Yeelight: switch on **LAN Control** in their app first.

**These can't be controlled locally** (they only work through their company's cloud). The hub
still lists them under *Other things on your Wi-Fi*, with a note:
Ring and Nest cameras and doorbells, Blink, most Smart Life / Tuya devices, Tapo hubs and
their sensors, Amazon Echo, LG TVs (not yet supported).

## Setting up the tablet

**You need:** Android 7 or newer. Every Samsung Galaxy Tab A from 2016 on qualifies. To check: Settings → About tablet → Software information.

1. **Clean it up (recommended).** Back up anything you want to keep, then factory reset it. Skip
   the Google account if you like. Connect it to your home Wi-Fi.
2. **Install F-Droid** (an app store) from **f-droid.org** in the tablet's browser. Allow
   "install unknown apps" when asked.
3. In F-Droid, install **Termux** and **Termux:Boot**. Don't use the Play Store version of
   Termux: it's out of date and won't work.
4. Open **Termux:Boot** once (this lets the hub start when the tablet turns on). Then open
   **Termux** and type:

   ```
   pkg install -y git && git clone https://github.com/YOUR-NAME/tablet-hub.git && bash tablet-hub/install.sh
   ```

   It takes 5–10 minutes. When it says **Done!**, the hub is running.
5. **Show the dashboard.** Open Chrome and go to `http://localhost:8080`. It starts scanning
   straight away. For a proper wall display, install **Fully Kiosk Browser** from the Play Store
   and set:
   - Start URL: `http://localhost:8080`
   - Keep screen on: on
   - Motion detection (wakes the screen when you walk up): on, if you want it
   - Start on boot: on

   Or, in Chrome: ⋮ menu → *Add to Home screen*. This opens full-screen.
6. **Stop Android from shutting the hub down:** Settings → Apps → Termux → Battery →
   **Unrestricted** (on some tablets: "Don't optimise" or "Never sleeping apps").
7. **Look after the battery.** A tablet plugged in all the time can swell. If your tablet has
   Settings → Battery → **Protect battery** (stops charging at 85%), turn it on. If not, plug the
   charger into a smart plug and let the hub switch it on and off.

## Setting up particular devices

- **Tapo plugs and bulbs:** tap any Tapo tile and enter the email and password you use in the Tapo app. You only do this once; every Tapo device then works. The password is turned into a login key on the tablet and isn't saved.
- **Tapo cameras:** these use a separate *camera account*. In the Tapo app: camera → ⚙ → Advanced settings → Camera Account. Then tap the camera tile here and enter that username and password.
- **Nanoleaf:** tap the tile, hold the power button on the Nanoleaf controller for 5–7 seconds until the lights flash, then tap **Pair**.
- **Arlo:** Settings ⚙ → Accounts → **Connect Arlo**. Enter your Arlo email and password, then the code Arlo emails you. Each camera gets a tile with its latest picture (taken the last time it saw motion), its battery and when it last saw motion, plus an arm/disarm tile. Tap a camera → **Open Arlo app for live video** (works best in Fully Kiosk Browser). This goes through Arlo's cloud using the same calls as the Arlo website (Arlo has no official way to do it), so Arlo can break it with an update.
- **Sensibo:** log in at home.sensibo.com, open the menu → **Account** → **API**, create a key and copy it.
  Then Settings ⚙ → Accounts → **Connect Sensibo** and paste it. Each Sensibo gets a tile under *Heating and cooling*.
- **eero, Wi-Fi groups and internet blocking:** Settings ⚙ → Accounts → **Connect eero**. Enter the email or phone number of your eero account, then the code eero sends you. Then go to **Wi-Fi groups** → **New group**, name it (e.g. "Sam"), tick their phone and Mac, and save. The group gets a tile: tap it to switch their internet **off** or **on**. "Off" uses eero's pause: the devices stay on your Wi-Fi but can't reach the internet. Any Profiles you already made in the eero app appear as tiles too. This also goes through eero's cloud (no official API).
  - You can block smart devices from the internet in the same way: they keep working from the hub. Don't do this to Arlo cameras, or to anything that needs its app or cloud.
- **Philips Hue:** tap the bridge tile, press the round button on top of the bridge, then tap **Pair**. Each Hue light appears in its Hue room.
- **Cameras:** tap the camera tile and enter the camera's username and password. On Tapo, first create a *Camera Account* in the Tapo app (camera settings → Advanced settings). If it still can't connect, paste the camera's RTSP address.
- **Samsung TV:** the first time you press a button, the TV asks whether to allow *Wall Tablet Hub*. Choose Allow. To switch the TV *on* from the hub, turn on *Power On with Mobile* in the TV's network settings.
- **Rooms:** tap ⋯ on any tile → choose a room. Edit the room list in Settings ⚙.
- **Something's missing?** Tap the scan button ⟳. Check that the device is on the same Wi-Fi as the tablet (not a guest network). Look under *Other things on your Wi-Fi* at the bottom.

## Scenes and schedules

- **Scenes** set several devices at once ("Movie night": Twinkly on a snowfall effect, lamp at 30%, heat pump on heat 21°).
  Tap **＋** in the scenes row (or Settings ⚙ → Scenes and schedules) → **New scene**. Set the devices the way you
  want them first, tick them, then **Save how they are now**. Effects, colours, brightness and heat pump settings
  are all remembered. Scenes appear as buttons along the top of the dashboard.
- **Schedules** run a scene, or switch one device on or off, at a time on chosen days. With no days ticked it runs
  once. Schedules run on the tablet, so it has to be on (it's on the wall, so it is).
- Anything more detailed (e.g. "weekdays at 6:30 heat pump on heat 21, fan low") is easiest to set up by asking the assistant.

## Talking to it (the assistant)

Tap the **microphone** at the top right and say or type what you want, for example:
"heat pump to 21 and turn on the tree", "make the Twinkly rainbow", "every weekday at 6:30 put the heat pump on heat 21",
"save the lounge lights as Movie night", "turn the heat pump off in an hour", "turn off Sam's internet at 9pm".

- It uses Claude, Anthropic's AI. You need a **Claude API key**: sign up at console.anthropic.com, add some credit
  (it's pay-as-you-go: roughly 1–3 cents per request), create an API key, and paste it into Settings ⚙ → Assistant.
  The key stays on the tablet.
- Claude only works out *what* you want. The hub does the switching itself, and checks every request against what
  each device can do. It will never claim something happened that didn't.
- Before it **turns off anyone's internet, disarms the cameras, or removes a device**, it asks you "Yes / No" on the screen.
- The microphone button works where the browser supports speech recognition (Chrome does). In Fully Kiosk it may not:
  then just tap the microphone key on the tablet's keyboard, which types what you say.
- It needs the internet (your local devices, scenes and schedules don't).

## Updating

Settings ⚙ → **Check for updates**. Or in Termux: `cd tablet-hub && git pull`, then restart the tablet.

## Privacy and security

Everything stays on your home network. Anyone on your Wi-Fi can open the dashboard, the same as
with most smart home apps. Saved settings and pairing keys are kept in `data/store.json` on the
tablet. The assistant sends Claude your request plus a list of your devices, scenes and schedules (names and
settings only) so it can work out what to do.

## For developers

```
npm install
npm test                 # unit tests + end-to-end test against simulated devices (needs root on Linux)
sudo node simulator/run.js
HUB_DISCOVERY_TARGET=127.0.0.1 HUB_LOCAL_IP=127.0.0.1 node server.js
```

- `discovery/`: finds devices with brand broadcasts, SSDP/UPnP, mDNS, ONVIF, and a sweep of the local /24 subnet that checks well-known ports.
- `adapters/`: one file per brand, each with the same parts: `discover` / `probe` / `refresh` / `action`. To add a brand, copy one and add it to `adapters/index.js`.
- `core/automation.js`: scenes and schedules. `core/assistant.js`: the assistant (Claude Messages API with tool use; the tools run on the tablet).
- `public/`: the dashboard, in plain JavaScript (no build step) so it runs on old Android WebView.
