# Blue950

Program the **Radtel RT-950 Pro** and **Radioddity Trivox** over Bluetooth, right
from your browser. Read the radio's channels, change them on your phone or PC,
and write them back. No cable, no account.

**Open it: https://gonzalu.github.io/Blue950/**

These radios share the same hardware, as does the Bajeton BJ-9000, but only the
Trivox has been tested. Blue950 is for the original firmware, not for Ferrite,
nicFW or other replacements.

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

## How to

- **Move a channel:** open it and change its zone or number. If that channel is
  in use, the two swap.
- **Add a list of repeaters:** export a CSV from CHIRP or RepeaterBook, then
  **⋯ → Add channels from a CSV**. They go into empty channels. Choose a zone
  first to start there.
- **Go back:** **⋯ → Undo the last write** or **Channels from a backup**, then
  **Write**.
- **Zones look wrong?** Check the firmware version under **Menu › About** on the
  radio, and switch **⋯ → Zones** to match.

Channels from a CSV that would transmit outside the US ham bands come in as
listen-only. You're responsible for transmitting only where you're licensed to.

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

Plain HTML and JavaScript, with no build step. Run `node test.mjs` for the tests.

## Credits

Built on the RT-950 Pro protocol work of Nathan G. Barguss (2E0NBS) and Nivin
Goonesekera (VK3NWG). MIT license; see [LICENSE](LICENSE).
