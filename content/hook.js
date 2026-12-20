/**
 * hook.js — runs in the page's own context (manifest "world": "MAIN").
 *
 * JioHotstar's cards show only a title: the year, language and type live in
 * the data its app downloads from /api/internal/bff/…. This script reads a
 * copy of those responses (the page's own requests are left untouched) and
 * hands a small summary of each title to content.js:
 *
 *   { img, title, year, lang, type }   keyed by the poster image path,
 *                                      which the card's <img> also uses.
 *
 * Nothing is sent anywhere else, and no extra requests are made.
 */
(() => {
  if (window.__lbhsHooked) return;
  window.__lbhsHooked = true;

  const API = /\/api\/internal\/bff\//;
  const SOURCE = "lbhs-hook";

  // content.js starts after the first API calls: keep what we've seen and
  // replay it when it asks
  const seen = new Map(); // img → summary
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data?.source === "lbhs-content" && e.data.type === "replay" && seen.size) {
      window.postMessage({ source: SOURCE, items: [...seen.values()] }, location.origin);
    }
  });

  const LANGS = {
    hindi: "hi", english: "en", tamil: "ta", telugu: "te", malayalam: "ml",
    kannada: "kn", bengali: "bn", marathi: "mr", punjabi: "pa", gujarati: "gu",
    odia: "or", korean: "ko", japanese: "ja", spanish: "es", french: "fr",
  };

  function slugOf(actions) {
    for (const a of actions?.on_click ?? []) {
      const nav = a.open_page_overlay ?? a.page_navigation ?? a.open_page;
      if (nav?.page_slug) return nav.page_slug;
      if (nav?.page_url) return nav.page_url;
    }
    return null;
  }

  function summarize(data) {
    const img = data?.image?.src;
    if (typeof img !== "string") return null;

    const info = data.expanded_content_poster?.content_info ?? data.content_info ?? null;
    const tags = (info?.tags ?? []).map((t) => String(t?.value ?? t ?? "").trim());
    const slug = slugOf(data.actions) ?? slugOf(data.expanded_content_poster?.actions) ?? "";

    let type = null;
    if (/\/movies\/|content_type%3Dmovie|content_type=movie/i.test(slug)) type = "Movie";
    else if (/\/shows\/|content_type%3Dshow/i.test(slug)) type = "Show";

    return {
      img,
      title: info?.title ?? data.image.alt ?? null,
      year:  tags.find((t) => /^(19|20)\d{2}$/.test(t)) ?? null,
      lang:  tags.map((t) => LANGS[t.toLowerCase()]).find(Boolean) ?? null,
      type,
    };
  }

  function harvest(json) {
    const items = [];
    const stack = [json];
    let guard = 0;
    while (stack.length && guard++ < 300000) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      if (o.data && typeof o.data === "object" && o.data.image) {
        const s = summarize(o.data);
        if (s && (s.year || s.type)) items.push(s);
      }
      for (const k in o) {
        const v = o[k];
        if (v && typeof v === "object") stack.push(v);
      }
    }
    if (!items.length) return;
    for (const it of items) seen.set(it.img, it);
    window.postMessage({ source: SOURCE, items }, location.origin);
  }

  function handleText(text) {
    try { harvest(JSON.parse(text)); } catch { /* not JSON */ }
  }

  // fetch
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const p = origFetch.apply(this, arguments);
    try {
      const url = typeof input === "string" ? input : input?.url ?? String(input);
      if (API.test(url)) {
        p.then((res) => res.clone().text()).then(handleText).catch(() => {});
      }
    } catch { /* never break the page */ }
    return p;
  };

  // XMLHttpRequest (used for rows loaded while scrolling)
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      if (API.test(String(url))) {
        this.addEventListener("load", () => {
          try {
            if (this.responseType === "" || this.responseType === "text") handleText(this.responseText);
            else if (this.responseType === "json") harvest(this.response);
          } catch { /* ignore */ }
        });
      }
    } catch { /* never break the page */ }
    return origOpen.apply(this, arguments);
  };
})();
