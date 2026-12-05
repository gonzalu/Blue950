# Blue950

<p align="center"><img src="docs/banner.png" width="820" alt="Blue950: program the Radtel RT-950 Pro and Radioddity Trivox over Bluetooth"></p>

Program the **Radtel RT-950 Pro** and **Radioddity Trivox** over Bluetooth, right
from your browser. Read the radio's channels, change them on your phone or PC,
and write them back. No cable, no account.

**Open it: https://gonzalu.github.io/Blue950/**

**Watch the walkthrough (3 minutes): https://youtu.be/puw_Kwg2wRw**

These radios share the same hardware, as does the Bajeton BJ-9000, but only the
Trivox has been tested. Blue950 is for the original firmware, not for Ferrite,
nicFW or other replacements.

<p align="center">
  <img src="docs/demo.gif" width="270" alt="Finding repeaters near a ZIP code, changing a channel, then writing the changes to the radio">
  &nbsp;
  <img src="docs/channels.png" width="270" alt="The channel list, with two changed channels outlined and a Write 2 button">
  &nbsp;
  <img src="docs/edit.png" width="270" alt="Editing a channel: name, frequencies, offset, tones, power, zone and scan">
</p>

## Where it runs

| Device | Browser |
| --- | --- |
| Windows / Mac / Linux / Android | Chrome or Edge |
| iPhone / iPad | [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) (Safari has no Web Bluetooth) |

Want to look around first? Add `?demo` to the address for a pretend radio.

## Quick start

1. Turn on the radio and its Bluetooth, and close the manufacturer's phone app.
2. Tap **Read radio** and choose **walkie-talkie**. It takes about two minutes.
3. The first time, tap **⋯**, then **Save a backup**. That unlocks writing.
4. Tap a channel to change it, or **＋ Add** for a new one.
5. Tap **Write**. Keep the radio on and close by until it says **Done**.

Edits stay on your device until you write them, even if you close the page.

## Find channels

On a computer this is on the right of the page. On a phone, tap **⋯**, then
**Find channels**.

- **Repeaters near you:** enter a ZIP code and a distance, pick the bands, and tap
  **Find repeaters**. Untick any you don't want, then add the rest.
- **Ready-made lists:** ham calling frequencies, NOAA weather, aircraft, marine,
  FRS/GMRS, MURS and CB. Apart from three ham calling channels, they're listen-only.
- **Tune by hand:** a short guide to shortwave, ham HF and AM stations. The radio
  tunes those on its own radio screen, so they can't be loaded as channels.

<p align="center"><img src="docs/find.png" width="270" alt="224 repeaters found near a Bronx ZIP code, nearest first, each with a tick box"></p>

## How to

- **Move a channel:** open it and change its zone or number. If that channel is
  in use, the two swap.
- **Add a list of repeaters:** export a CSV from CHIRP or RepeaterBook, then
  **⋯ → Add channels from a CSV**. They go into empty channels. Choose a zone
  first to start there.

  <img src="docs/import.png" width="270" alt="457 New York repeaters added from a CSV, outlined until they're written">

- **Go back:** **⋯ → Undo the last write** or **Channels from a backup**, then
  **Write**.
- **Zones look wrong?** Check the firmware version under **Menu › About** on the
  radio, and switch **⋯ → Zones** to match.

Channels from a CSV that would transmit outside the 2 m, 1.25 m and 70 cm ham
bands come in as listen-only. You're responsible for transmitting only where you're licensed to.

<p align="center"><img src="docs/desktop.png" width="720" alt="Blue950 on a computer, with the quick start on the left and Find channels on the right"></p>

## How it keeps the radio safe

- It writes channels 1–960 and nothing else. Settings, APRS and calibration are
  never touched.
- It writes only what changed, and only if the radio still holds what was last
  read.
- The radio must confirm every block before the next one is sent. At the first
  problem it stops.
- Afterward it reads the channels back and compares them.

If a write is cut off, turn the radio off and on, tap **Read radio**, then
**Write**. Still, use it at your own risk, and keep your backup. It holds your
radio's calibration, so don't post it publicly.

## For developers

Plain HTML and JavaScript, with no build step. Run `node test.mjs` for the tests,
and `node update-repeaters.mjs` to refresh the repeater list.

## Privacy

Your channels stay on your device. A repeater search sends only the ZIP code, to
[Zippopotam.us](https://api.zippopotam.us), to find out where it is.

## Credits

Built on the RT-950 Pro protocol work of Nathan G. Barguss (2E0NBS) and Nivin
Goonesekera (VK3NWG). Repeater data from
[Hearham](https://hearham.com/repeaters). MIT license; see [LICENSE](LICENSE).
