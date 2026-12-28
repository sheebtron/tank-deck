# Fish Tank for Stream Deck

A Windows Stream Deck plugin that turns a profile into a small animated aquarium. Fish swim across keys; tapping the glass scares them, feeding drops pellets, and cleaning removes dirt square by square. It includes freshwater, saltwater and deep-sea creatures, animated plecos and glass-cleaning snails, selectable backgrounds, sharks, a dolphin, and four saved tanks.

![Tank Deck aquarium and controls in Stream Deck](docs/tank-preview.png)

A fish tank for your dusty unused Stream Deck.

## Requirements

- Windows 10 or newer and Stream Deck 7.1 or newer.
- A Stream Deck with a grid of keys. The supplied layout was built for a 5-by-3 Stream Deck. Other layouts can use the actions but may need a different arrangement.

## Install

In Windows File Explorer, enter `%APPDATA%\Elgato\StreamDeck\Plugins` in the address bar to open the plugins folder. Copy the plugin folder itself there, not just its contents. Keep a backup of any existing copy before replacing it.

1. Quit Stream Deck. Copy `com.aquarium.fishtank.sdPlugin` into `%APPDATA%\Elgato\StreamDeck\Plugins` and restart Stream Deck. Back up any existing folder with the same name first.
2. Create a dedicated Stream Deck profile. Drag **Aquarium** onto the keys you want in the scene. Each key needs the Aquarium action to display its part of the tank and respond to presses.
3. For the 5-by-3 layout, place **Clean Tank**, **Fish Store**, **Saved Tanks**, and **Food Toggle** on the bottom row after the first Aquarium key. Keep the three left-column keys as Aquarium actions. The store uses those keys for its Fresh, Salt and Deep Sea sections.

The plugin does not create or replace profiles automatically. Physical gaps between keys interrupt the picture.

## Use

- Tap an Aquarium key to tap the glass and scare fish. Press **Feed** to toggle feeding; then press an Aquarium key to drop a pellet there. Press Feed again to return to tapping.
- Press **Clean** to enter cleaning mode. Press individual Aquarium keys to scrub them, then press Clean again to leave. Dirt builds independently per square and is saved with each tank. Plecos and marine snails gradually clean their panels.
- Press **Store** to choose creatures and backgrounds. The left column selects Fresh, Salt or Deep Sea; the bottom arrows change pages. Tap a creature to add one, or hold its key for at least one second and release to remove every creature of that type from the current tank. Each type is limited to 10 and each tank to 15 creatures. Choose **Background** to change the current tank's scene, then **Leave Store** to return.
- Press **Tanks** to select one of four saved tanks. Fish, backgrounds, dirt, eggs and baby growth timers are saved by Stream Deck per device. Temporary food and fish positions reset when the plugin restarts.
- In Sunset or Day Reef, two adult clownfish can breed at the anemone. Eggs hatch after 30 seconds when the full clutch fits within the tank limits. Hatch sizes 1, 2 and 4 use weights 90:8:3. Young clownfish swim freely for 10 minutes, then return to the anemone.

## Development

The plugin is self-contained: `plugin.js` communicates with Stream Deck using its bundled Node.js 24 runtime and WebSocket API. Sprite assets live in `images/`. The project contains small Node.js behavior checks; run them from this directory, for example:

```powershell
node verify-cleaning.cjs
node verify-hold-clear.cjs
node verify-input-response.cjs
```

To uninstall, quit Stream Deck, remove the plugin folder from the Stream Deck Plugins directory, and restart the app.

In the Salt section, predatory sharks attempt to catch every fourth eligible fish they pass, permanently removing caught fish from the current saved tank. Nurse sharks do not hunt fish. The dolphin attempts to catch every tenth eligible fish it passes and sometimes blows bubbles, with a rare heart-bubble animation.

Leatherback and Green Sea Turtle are in the Salt section. Each turtle attempts to catch every fourth jellyfish it passes; a caught jellyfish is removed from the current saved tank.
