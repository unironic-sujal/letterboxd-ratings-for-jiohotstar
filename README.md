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

- **Movies only** — Rows load as you scroll and every movie gets a badge; TV shows, sports and live channels are skipped

- **Out of the way** — The badge sits in the poster's bottom-left corner, above JioHotstar's "NEWLY ADDED" style labels, and also appears on the preview that opens when you hover a card

- **Hover detail card** — Hover any badge to see title, year, star rating, rating count, and a direct Letterboxd link. Click the badge to open the film on Letterboxd

- **Right film, every time** — Titles are matched on TMDB by name, year and language (JioHotstar has many remakes and dubs that share a name), and a Letterboxd page is only accepted if it is that exact TMDB film. No badge is better than a wrong one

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
JioHotstar loads its rows as JSON (on page load and as you scroll)
        ↓
hook.js (runs in the page) reads that JSON as it arrives: for each poster,
the title, release year, language and whether it is a movie or a show
        ↓
content.js finds the cards on screen ([data-testid="action"], labelled
"Title,Movie") and links each one to that data through its poster image
        ↓
Background worker checks the local cache
        ↓ (cache miss)
TMDB search: same title + same year (±1 for festival dating), narrowed
to the language JioHotstar lists → TMDB id
        ↓
Letterboxd film pages tried by slug (title, title-year…) and accepted only
when the page's TMDB id matches
        ↓
Result cached locally + badge added to the card
```

Letterboxd's `/tmdb/` redirect and search pages are behind a Cloudflare
check that extensions can't pass, which is why pages are found by slug.
The TMDB API is called through `api.tmdb.org` first, as some Indian ISPs
block `api.themoviedb.org`.

---

## Project structure

```
letterboxd ratings for JioHotstar/
├── manifest.json
├── background/
│   ├── background.js     # Service worker — handles messages, cache TTL
│   ├── letterboxd.js     # TMDB match + Letterboxd page lookup
│   └── cache.js          # chrome.storage.local TTL wrapper
├── content/
│   ├── hook.js           # Runs in the page: reads title data JioHotstar downloads
│   └── content.js        # Finds cards, adds badges + hover card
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

This extension does not collect any personal data. All processing happens locally in your browser. To find a film's year and language it reads the catalogue data JioHotstar's own page downloads; it never reads your account, profile or watch history. Ratings are fetched from letterboxd.com and the TMDB API (api.tmdb.org / api.themoviedb.org); only movie titles and years are sent. See [PRIVACY.md](PRIVACY.md).

---

## Contributing

Issues and pull requests are welcome! If a movie is showing the wrong rating, please open an issue with:
- The movie name
- The JioHotstar URL
- What rating was shown vs. what it should be

---

## License

MIT
