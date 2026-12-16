# Skyblock Prices

A small desktop app for Hypixel Skyblock players. It shows Bazaar prices and Auction House lowest BIN prices in a small window, like a stock market ticker for Skyblock items.

Built with [Neutralinojs](https://neutralino.js.org/). The app uses the webview that the OS already has, so it is small and needs no extra runtime.

## Features

- Bazaar items and Auction House items in one window.
- Add an expected price after an item ID. The card border color shows the percent difference (red = lower, green = higher).
- Auto refresh with a configurable interval (5 to 120 minutes).
- 12-hour or 24-hour time format.
- Choose if the border color compares the buy price or the sell price.
- Settings are saved on the computer and loaded on the next start.

## Run

Needs Node.js (for the Neutralinojs command line tool).

```bash
npm install
npm start
```

## Build a release

```bash
npm run build
```

The output is in `dist/`. Builds for Linux, Windows, and macOS are in `dist/<app>/`. Cross-compiled builds may need extra setup on some systems; build on the target OS for best results.

## Files

- `resources/index.html`, `resources/styles.css` - window layout and style.
- `resources/js/main.js` - settings, timers, API requests, and drawing.
- `neutralino.config.json` - app name, window size, and allowed native APIs.

## APIs

- Bazaar: `https://api.hypixel.net/skyblock/bazaar`
- Auction House: `https://sky.coflnet.com/api/auctions/tag/<tag>/active/bin`
