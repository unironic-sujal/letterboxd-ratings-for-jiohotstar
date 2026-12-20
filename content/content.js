/**
 * content.js — Letterboxd Ratings for JioHotstar
 *
 * JioHotstar cards look like:
 *   <div data-testid="action" aria-label="Singham Returns,Movie">
 *     <article> <div data-testid="hs-image"> <img src=".../sources/r1/cms/prod/…-v">
 *
 * The label gives the title and type ("Movie", "Tv show"…). The year and
 * language aren't on the card: hook.js reads them from the data JioHotstar's
 * app downloads and posts them here, keyed by the poster image path.
 *
 * Only movies get a badge. The background worker matches title + year (+
 * language) on TMDB and accepts a Letterboxd page only if it is that film.
 */

// ── Global guard: suppress "Extension context invalidated" errors ──────────
window.addEventListener("unhandledrejection", (event) => {
  const msg = event.reason?.message ?? String(event.reason ?? "");
  if (
    msg.includes("Extension context invalidated") ||
    msg.includes("Could not establish connection") ||
    msg.includes("receiving end does not exist")
  ) {
    event.preventDefault();
  }
}, { capture: true });

(() => {
  const KEY_ATTR = "lbhsKey"; // host.dataset.lbhsKey = poster path being shown
  const CARD_SEL = '[data-testid="action"][aria-label]';
  let dead = false;

  // ── Settings ────────────────────────────────────────────────────────────

  let settings = {
    enabled:       true,
    showBadge:     true,
    showHoverCard: true,
    minRating:     0,
  };

  chrome.storage.local.get("lbhs_settings", (result) => {
    settings = { ...settings, ...(result?.lbhs_settings ?? {}) };
    applyAllSettings();
    scan();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (!changes["lbhs_settings"]) return;
    const wasEnabled = settings.enabled;
    settings = { ...settings, ...(changes["lbhs_settings"].newValue ?? {}) };
    applyAllSettings();
    if (settings.enabled && !wasEnabled) scan();
  });

  function badgeVisible(rating) {
    if (!settings.enabled || !settings.showBadge) return false;
    return !(settings.minRating > 0 && rating < settings.minRating);
  }

  function applyAllSettings() {
    document.querySelectorAll(".kym-badge").forEach((badge) => {
      badge.style.display = badgeVisible(parseFloat(badge.dataset.rating ?? "0")) ? "" : "none";
    });
    if (!settings.enabled || !settings.showHoverCard) removeHoverCard();
  }

  // ── Messaging ───────────────────────────────────────────────────────────

  async function msg(payload) {
    if (dead) return null;
    if (!chrome?.runtime?.id) { dead = true; return null; }
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch (err) {
      if (String(err?.message).includes("context invalidated")) dead = true;
      return null;
    }
  }

  // ── Utilities ───────────────────────────────────────────────────────────

  const fmtCount = (n) => {
    if (!n || isNaN(n)) return "";
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return Math.round(n / 1e3) + "K";
    return String(n);
  };
  const fmtR = (r) => Number(r).toFixed(2);
  const tierOf = (r) => (r >= 4 ? "green" : r >= 3 ? "orange" : r >= 2 ? "amber" : "red");
  const esc  = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function starBar(rating) {
    let h = "";
    for (let i = 1; i <= 5; i++) {
      const f = Math.min(1, Math.max(0, rating - (i - 1)));
      const cls = f >= 0.75 ? "full" : f >= 0.25 ? "half" : "empty";
      h += `<span class="kym-star kym-star-${cls}">★</span>`;
    }
    return h;
  }

  /** "Singham Returns,Movie" → { title: "Singham Returns", type: "Movie" } */
  function parseLabel(label) {
    const i = label.lastIndexOf(",");
    if (i <= 0) return { title: label.trim(), type: null };
    return { title: label.slice(0, i).trim(), type: label.slice(i + 1).trim() };
  }

  /** ".../upload/f_auto,q_90,w_128/sources/r1/cms/prod/2503/1794569462503-v" → "sources/r1/…-v" */
  function imagePath(img) {
    const src = img?.currentSrc || img?.getAttribute("src") || "";
    return src.match(/(sources\/[^?#\s]+)/)?.[1] ?? null;
  }

  const isMovie = (type) => /^movie$/i.test(type ?? "");

  // ── Title data from hook.js (poster path → title, year, lang, type) ─────

  const meta = new Map();
  const metaWaiters = new Map(); // path → [resolve]

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "lbhs-hook" || !Array.isArray(e.data.items)) return;
    for (const it of e.data.items) {
      if (typeof it?.img !== "string") continue;
      meta.set(it.img, it);
      metaWaiters.get(it.img)?.forEach((resolve) => resolve(it));
      metaWaiters.delete(it.img);
    }
  });
  window.postMessage({ source: "lbhs-content", type: "replay" }, location.origin);

  /** Resolves with the title's data, or null if it doesn't arrive in time. */
  function waitForMeta(path, ms) {
    if (meta.has(path)) return Promise.resolve(meta.get(path));
    return new Promise((resolve) => {
      const list = metaWaiters.get(path) ?? [];
      list.push(resolve);
      metaWaiters.set(path, list);
      setTimeout(() => resolve(meta.get(path) ?? null), ms);
    });
  }

  // ── Card discovery ──────────────────────────────────────────────────────

  function describeCard(card) {
    const host = card.querySelector('[data-testid="hs-image"]');
    if (!host) return null;
    const path = imagePath(host.querySelector("img"));
    if (!path) return null;
    const { title, type } = parseLabel(card.getAttribute("aria-label") ?? "");
    return { card, host, path, title, type };
  }

  function scan() {
    if (!settings.enabled || dead) return;

    for (const card of document.querySelectorAll(CARD_SEL)) {
      const info = describeCard(card);
      if (!info) continue;
      const { host, path } = info;
      const current = host.dataset[KEY_ATTR];

      if (current === path && host.dataset.lbhsState === "failed") {
        if (!retryDue(path)) continue;
      } else if (current === path) {
        if (host.dataset.lbhsState === "done" && !host.querySelector(":scope > .kym-badge")) {
          ratingByPath.get(path)?.then((data) => {
            if (host.dataset[KEY_ATTR] === path) renderBadge(host, data);
          });
        }
        continue;
      }

      // New card, or a card re-used for another title
      clearHost(host);
      host.dataset[KEY_ATTR] = path;
      host.dataset.lbhsState = "pending";
      io.observe(host);
    }
    decoratePreviews();
  }

  function clearHost(host) {
    io.unobserve(host);
    host.querySelector(":scope > .kym-badge")?.remove();
    delete host.dataset[KEY_ATTR];
    delete host.dataset.lbhsState;
  }

  // ── Rating lookup ───────────────────────────────────────────────────────

  const ratingByPath = new Map(); // poster path → Promise<data|null|undefined>
  const failedAt = new Map();
  const RETRY_AFTER_MS = 60_000;

  function retryDue(path) {
    const t = failedAt.get(path);
    if (t === undefined) return true;
    if (Date.now() - t < RETRY_AFTER_MS) return false;
    failedAt.delete(path);
    ratingByPath.delete(path);
    return true;
  }

  // Resolves to the rating data, null (nothing to show), or undefined
  // (transient failure, retried later)
  function getRating(info) {
    if (!ratingByPath.has(info.path)) {
      const p = lookupRating(info).catch(() => undefined);
      ratingByPath.set(info.path, p);
      p.then((data) => { if (data === undefined) failedAt.set(info.path, Date.now()); });
    }
    return ratingByPath.get(info.path);
  }

  async function lookupRating(info) {
    if (info.type && !isMovie(info.type)) return null; // TV shows, sports…

    const m = await waitForMeta(info.path, 5000);
    if (m?.type && !isMovie(m.type)) return null;
    if (!info.type && !m?.type) return null; // can't tell it's a movie

    const title = (m?.title || info.title || "").trim();
    if (!title) return null;
    const year = m?.year ?? null;
    const lang = m?.lang ?? null;

    const cacheKey = `t:${title.toLowerCase()}|${year ?? ""}|${lang ?? ""}`;
    const cached = await msg({ type: "GET_CACHED", cacheKey });
    if (cached?.hit) return cached.data;
    if (dead) return undefined;

    const res = await msg({ type: "GET_RATING", cacheKey, title, year, lang });
    if (!res?.success) return undefined;
    return res.data;
  }

  async function processHost(host) {
    const card = host.closest(CARD_SEL);
    const info = card && describeCard(card);
    if (!info || host.dataset[KEY_ATTR] !== info.path) return;

    host.dataset.lbhsState = "loading";
    const data = await getRating(info);
    if (host.dataset[KEY_ATTR] !== info.path) return; // card changed meanwhile

    if (data === undefined) {
      host.dataset.lbhsState = "failed";
      setTimeout(scheduleScan, RETRY_AFTER_MS + 1000);
      return;
    }
    host.dataset.lbhsState = "done";
    renderBadge(host, data);
  }

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      if (settings.enabled) processHost(e.target);
      else { delete e.target.dataset[KEY_ATTR]; delete e.target.dataset.lbhsState; }
    }
  }, { rootMargin: "300px 600px" });

  // ── Badge + hover card ──────────────────────────────────────────────────

  function renderBadge(host, data) {
    host.querySelector(":scope > .kym-badge")?.remove();
    if (!data || data.rating == null || isNaN(data.rating)) return;

    if (getComputedStyle(host).position === "static") host.style.position = "relative";

    const badge = document.createElement("div");
    badge.className = `kym-badge kym-badge-${tierOf(data.rating)}`;
    badge.textContent = fmtR(data.rating);
    badge.dataset.rating = String(data.rating);
    badge.title = "Letterboxd rating: open on Letterboxd";
    badge.setAttribute("role", "link");
    if (!badgeVisible(data.rating)) badge.style.display = "none";

    // The card opens JioHotstar's details on click: keep badge clicks for us
    badge.addEventListener("pointerdown", (e) => e.stopPropagation());
    badge.addEventListener("mousedown", (e) => e.stopPropagation());
    badge.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (data.url) window.open(data.url, "_blank", "noopener,noreferrer");
    });

    badge.addEventListener("mouseenter", () => showHoverCard(badge, data));
    badge.addEventListener("mouseleave", scheduleHoverCardRemoval);

    host.appendChild(badge);
  }

  let hoverCard = null;
  let hoverTimer = null;

  function removeHoverCard() {
    clearTimeout(hoverTimer);
    hoverCard?.remove();
    hoverCard = null;
  }

  function scheduleHoverCardRemoval() {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (hoverCard && !hoverCard.matches(":hover")) removeHoverCard();
    }, 200);
  }

  function showHoverCard(badge, data) {
    if (!settings.enabled || !settings.showHoverCard) return;
    removeHoverCard();

    const count = fmtCount(data.ratingCount);
    const tier  = tierOf(data.rating);

    const hc = document.createElement("div");
    hc.className = "kym-hover-card";
    hc.innerHTML = `
      <a class="kym-hc-inner" href="${esc(data.url)}" target="_blank" rel="noopener noreferrer">
        <div class="kym-hc-header">
          <span class="kym-hc-title">${esc(data.title ?? "")}</span>
          ${data.year ? `<span class="kym-hc-year">${esc(data.year)}</span>` : ""}
        </div>
        <div class="kym-hc-stats-row">
          <div class="kym-hc-stars">${starBar(data.rating)}</div>
          <span class="kym-hc-score kym-text-${tier}">${fmtR(data.rating)}</span>
          ${count ? `<span class="kym-hc-count">${count} ratings</span>` : ""}
        </div>
        <div class="kym-hc-footer">View on Letterboxd ↗</div>
      </a>`;
    document.body.appendChild(hc);
    hoverCard = hc;

    const b = badge.getBoundingClientRect();
    const r = hc.getBoundingClientRect();
    const gap = 8;
    let top = b.top - r.height - gap;
    if (top < gap) top = b.bottom + gap;
    const left = Math.min(Math.max(gap, b.left), window.innerWidth - r.width - gap);
    hc.style.top  = `${top}px`;
    hc.style.left = `${left}px`;
    requestAnimationFrame(() => hc.classList.add("kym-hover-card-visible"));

    hc.addEventListener("mouseleave", scheduleHoverCardRemoval);
  }

  // Page scroll only: carousels scroll internally
  window.addEventListener("scroll", removeHoverCard, { passive: true });

  // ── JioHotstar's hover preview ──────────────────────────────────────────
  // Hovering a card opens a larger preview in a separate layer that covers
  // the card and its badge: show the same badge on the preview's image.

  const PREVIEW_SEL = '[data-testid="tray-card-hover"]';
  let lastCard = null;
  document.addEventListener("pointerover", (e) => {
    const card = e.target instanceof Element && e.target.closest(CARD_SEL);
    if (card) lastCard = card;
  }, { passive: true, capture: true });

  const normTitle = (s) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

  function decoratePreviews() {
    for (const preview of document.querySelectorAll(PREVIEW_SEL)) {
      // The preview's main picture comes first (a title logo follows)
      const img = [...preview.querySelectorAll("img[alt]")].find((i) => imagePath(i));
      const host = img?.parentElement;
      if (!host) continue;
      preview.querySelectorAll(".kym-badge").forEach((b) => { if (b.parentElement !== host) b.remove(); });

      // The preview belongs to the card under the pointer; check the title
      const info = lastCard?.isConnected ? describeCard(lastCard) : null;
      const match = info && info.host.dataset.lbhsState === "done" &&
        normTitle(info.title) === normTitle(img.alt) ? info : null;
      const key = match?.path ?? "";
      if (host.dataset[KEY_ATTR] === key && (!key || host.querySelector(":scope > .kym-badge"))) continue;

      host.dataset[KEY_ATTR] = key;
      host.querySelector(":scope > .kym-badge")?.remove();
      if (!match) continue;
      ratingByPath.get(match.path)?.then((data) => {
        if (host.dataset[KEY_ATTR] === key) renderBadge(host, data);
      });
    }
  }

  // ── Observe the SPA ─────────────────────────────────────────────────────

  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 250);
  }

  new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "attributes") { scheduleScan(); return; }
      for (const n of m.addedNodes) {
        if (!(n instanceof Element) || !n.classList.contains("kym-badge")) { scheduleScan(); return; }
      }
      for (const n of m.removedNodes) {
        if (!(n instanceof Element) || !n.classList.contains("kym-badge")) { scheduleScan(); return; }
      }
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src", "aria-label"], // cards re-used for another title
  });

  scan();
})();
