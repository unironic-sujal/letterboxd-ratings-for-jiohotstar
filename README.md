# Letterboxd Ratings for JioHotstar

A Chrome extension that overlays **Letterboxd community ratings** on every movie tile as you browse [JioHotstar](https://www.hotstar.com) — no clicking, no searching, no account needed.

![License](https://img.shields.io/badge/license-MIT-00e054)

---

## Features

- **Instant badges** — Color-coded rating pills appear automatically on every movie poster
  - 🟢 **Green** — 4.0 and above
  - 🟠 **Orange** — 3.0–3.9
  - 🟡 **Amber** — 2.0–2.9
  - 🔴 **Red** — below 2.0

- **All page types covered** — Works on home page rows, browse categories, "View All" collection grids, and search results

- **Landscape + portrait** — Badges auto-position: top-left on landscape tiles (avoids the play button), bottom-left on portrait posters

- **Hover detail card** — Hover any badge to see title, year, star rating, rating count, and a direct Letterboxd link

- **Smart disambiguation** — Multi-step matching (Hotstar content ID → TMDB ID → Letterboxd search) ensures the right rating even for common titles

- **Min. rating filter** — Slider in the popup to hide badges below a score you set (e.g. only show ≥ 3.5)

- **Smart caching** — Ratings cached locally for 1, 7, or 30 days (your choice). Repeat visits are instant

- **Privacy first** — No account, no tracking, no personal data collected

---

## Screenshots

> Coming soon

---

## Installation

### Manual install (developer mode)
1. Download or clone this repo
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** and select the repo folder

---

## How it works

```
JioHotstar page loads
        ↓
Content script detects movie tiles (IntersectionObserver + MutationObserver)
        ↓
Two card types handled:
  • Tray cards  → title from aria-label, type-filtered by ",Movie" suffix
  • Anchor cards → title + contentId from <a href="/in/movies/{slug}/{id}">
        ↓
Background worker checks local cache
        ↓ (cache miss)
Strategy 1: Hotstar contentId → TMDB lookup → letterboxd.com/tmdb/{id}
Strategy 2: Title + year → TMDB search → letterboxd.com/tmdb/{id}
Strategy 3: Letterboxd direct slug from title
Strategy 4: Letterboxd search (popularity-ranked fallback)
        ↓
Result cached locally + badge injected on tile
```

---

## Project structure

```
letterboxd ratings for JioHotstar/
├── manifest.json
├── background/
│   ├── background.js     # Service worker — handles messages, cache TTL
│   ├── letterboxd.js     # 4-strategy Letterboxd rating fetcher
│   └── cache.js          # chrome.storage.local TTL wrapper
├── content/
│   └── content.js        # Badge injection + hover card + IntersectionObserver
├── ui/
│   └── styles.css        # Badge + hover card styles
├── popup/
│   ├── popup.html
│   ├── popup.js
│   └── popup.css
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## Settings

| Setting | Description | Default |
|---|---|---|
| Enable extension | Master toggle | On |
| Badge on posters | Show rating pill on tiles | On |
| Hover detail card | Show expanded card on hover | On |
| Cache duration | 1 / 7 / 30 days | 7 days |
| Min. rating filter | Hide badges below this score | Off |

---

## Privacy

This extension does not collect any personal data. All processing happens locally in your browser. No data is sent to any server other than the public Letterboxd and TMDB APIs to fetch ratings.

---

## Contributing

Issues and pull requests are welcome! If a movie is showing the wrong rating, please open an issue with:
- The movie name
- The JioHotstar URL
- What rating was shown vs. what it should be

---

## License

MIT
