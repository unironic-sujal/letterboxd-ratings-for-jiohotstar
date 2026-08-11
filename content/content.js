/**
 * content.js — Letterboxd Ratings for JioHotstar
 *
 * Two card types are handled:
 *
 * ── Type A: Anchor cards ─────────────────────────────────────────────────────
 *   <a href="/in/movies/{slug}/{contentId}">
 *   Found on: search results, "More Like This" rows, some listing pages.
 *   Detection: a[href*="/movies/"] NOT inside a [data-testid="tray-card-default"]
 *
 * ── Type B: Tray cards ───────────────────────────────────────────────────────
 *   <div data-testid="tray-card-default">
 *     <div data-testid="action" aria-label="Title,Movie">
 *       <article>
 *         <div data-testid="hs-image" style="position:relative"> ← badge target
 *
 *   Found on: carousel rows (home/browse) AND grid collection pages (/browse/...).
 *   This is the SAME React component — covers everything `.swiper-slide` missed.
 *   Movie filter: aria-label must end with ",Movie".
 *   TV shows end with ",Tv show" and are skipped automatically.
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

(async () => {
  const PROCESSED_ANCHOR = "data-lbhs-done";
  const PROCESSED_TRAY   = "data-lbhs-tc-done";
  const inFlight = new Map();
  let dead = false;

  // ── Settings ────────────────────────────────────────────────────────────────
  let settings = {
    enabled: true,
    showBadge: true,
    showHoverCard: true,
    minRating: 0,
  };

  function loadSettings() {
    chrome.storage.local.get("lbhs_settings", (result) => {
      const s = result?.lbhs_settings ?? {};
      settings.enabled      = s.enabled      ?? true;
      settings.showBadge    = s.showBadge    ?? true;
      settings.showHoverCard= s.showHoverCard?? true;
      settings.minRating    = parseFloat(s.minRating ?? 0);
      applySettings();
    });
  }

  function applySettings() {
    document.querySelectorAll(".kym-badge[data-rating]").forEach((badge) => {
      if (!settings.enabled || !settings.showBadge) {
        badge.style.display = "none";
      } else {
        const r = parseFloat(badge.dataset.rating ?? "0");
        badge.style.display = (settings.minRating > 0 && r < settings.minRating) ? "none" : "";
      }
    });
    // Close any open hover card if hover or extension is disabled
    if (!settings.enabled || !settings.showHoverCard) {
      document.querySelector(".kym-hover-card")?.remove();
    }
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes["lbhs_settings"]) {
      const s = changes["lbhs_settings"].newValue ?? {};
      settings.enabled      = s.enabled      ?? true;
      settings.showBadge    = s.showBadge    ?? true;
      settings.showHoverCard= s.showHoverCard?? true;
      settings.minRating    = parseFloat(s.minRating ?? 0);
      applySettings();
    }
  });

  loadSettings();

  // ── Safe messaging ──────────────────────────────────────────────────────────
  async function msg(payload) {
    if (dead) return null;
    if (!chrome?.runtime?.id) { dead = true; return null; }
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch {
      dead = true;
      return null;
    }
  }

  // ── Utilities ───────────────────────────────────────────────────────────────
  const fmt  = (n) => {
    if (!n || isNaN(n)) return "";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return Math.round(n / 1e3) + "K";
    return String(n);
  };
  const fmtR = (r) => Number(r).toFixed(2);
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

  // ── Hotstar URL helpers (used by Type A) ────────────────────────────────────
  function contentIdFromHref(href) {
    if (!href) return null;
    const m = href.match(/\/movies\/[^/]+\/(\d{6,})/);
    return m ? m[1] : null;
  }

  function slugFromHref(href) {
    if (!href) return null;
    const m = href.match(/\/movies\/([^/]+)\/\d{6,}/);
    return m ? m[1] : null;
  }

  function slugToTitle(slug) {
    if (!slug) return null;
    return slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }

  // ── Title extraction (for Type A anchor cards) ──────────────────────────────
  function extractTitleFromAnchor(anchor) {
    const img = anchor.querySelector("img[alt]");
    if (img?.alt && img.alt.trim().length > 1 && img.alt.trim().length < 200) return img.alt.trim();
    const aria = anchor.getAttribute("aria-label");
    if (aria && aria.trim().length > 1 && aria.trim().length < 200) return aria.trim();
    for (const sel of ["h1", "h2", "h3", "h4"]) {
      const txt = anchor.querySelector(sel)?.textContent?.trim();
      if (txt && txt.length > 1 && txt.length < 200) return txt;
    }
    for (const sel of [".title", "[class*='title']", "span", "p"]) {
      const txt = anchor.querySelector(sel)?.textContent?.trim();
      if (txt && txt.length > 1 && txt.length < 120 && !txt.includes("\n")) return txt;
    }
    return slugToTitle(slugFromHref(anchor.getAttribute("href") ?? ""));
  }

  function extractYearFromContent(el) {
    // Search INSIDE the element first — landscape cards embed year in their own text
    if (el.textContent && el.textContent.length < 3000) {
      const m = el.textContent.match(/\b(19\d{2}|20[012]\d)\b/);
      if (m) return m[0];
    }
    // Walk UP ancestors — for cards without year in their own markup
    let node = el.parentElement;
    for (let i = 0; i < 4 && node; i++) {
      if (node.textContent && node.textContent.length < 1000) {
        const m = node.textContent.match(/\b(19\d{2}|20[012]\d)\b/);
        if (m) return m[0];
      }
      node = node.parentElement;
    }
    return null;
  }

  // ── Overflow fix ────────────────────────────────────────────────────────────
  function forceAncestorOverflow(el) {
    let node = el;
    for (let i = 0; i < 5 && node && node !== document.body; i++) {
      const rect = node.getBoundingClientRect();
      if (rect.width > window.innerWidth * 0.85) break;
      const cs = window.getComputedStyle(node);
      if (cs.overflow !== "visible") node.style.setProperty("overflow", "visible", "important");
      node = node.parentElement;
    }
  }

  // ── Badge + hover card ──────────────────────────────────────────────────────
  function injectBadge(target, data) {
    target.querySelector(".kym-badge")?.remove();

    const pos = window.getComputedStyle(target).position;
    if (pos === "static") target.style.position = "relative";

    forceAncestorOverflow(target);

    const r    = data.rating;
    const tier = r >= 4 ? "green" : r >= 3 ? "orange" : r >= 2 ? "amber" : "red";

    const badge = document.createElement("div");
    badge.className = `kym-badge kym-badge-${tier}`;
    badge.textContent = fmtR(r);
    badge.dataset.rating = String(r);

    // Landscape cards → badge at top-left (away from play button)
    // Portrait cards  → badge at bottom-left (CSS default)
    if (target.offsetWidth > target.offsetHeight) {
      badge.style.top    = "6px";
      badge.style.bottom = "auto";
    }

    // Respect showBadge and enabled toggles
    if (!settings.enabled || !settings.showBadge) {
      badge.style.display = "none";
    } else if (settings.minRating > 0 && r < settings.minRating) {
      badge.style.display = "none";
    }

    target.appendChild(badge);
  }

  function injectHoverCard(target, title, data) {
    const badge = target.querySelector(".kym-badge");
    if (!badge) return;

    const count = fmt(data.ratingCount);
    const year  = data.year ?? "";
    const r     = data.rating;
    const tier  = r >= 4 ? "green" : r >= 3 ? "orange" : r >= 2 ? "amber" : "red";

    badge._kymHoverHTML = `
      <a class="kym-hc-inner" href="${esc(data.url)}" target="_blank" rel="noopener noreferrer">
        <div class="kym-hc-header">
          <span class="kym-hc-title">${esc(title)}</span>
          ${year ? `<span class="kym-hc-year">${esc(year)}</span>` : ""}
        </div>
        <div class="kym-hc-stats-row">
          <div class="kym-hc-stars">${starBar(r)}</div>
          <span class="kym-hc-score kym-text-${tier}">${fmtR(r)}</span>
          ${count ? `<span class="kym-hc-count">${count} ratings</span>` : ""}
        </div>
        <div class="kym-hc-footer">View on Letterboxd ↗</div>
      </a>`;

    badge.style.pointerEvents = "auto";
    badge.style.cursor = "pointer";

    badge.addEventListener("mouseenter", () => {
      // Check settings at event-time so toggling off takes effect immediately
      if (!settings.enabled || !settings.showHoverCard) return;
      document.querySelector(".kym-hover-card")?.remove();
      const hc = document.createElement("div");
      hc.className = "kym-hover-card kym-hover-card-visible";
      hc.innerHTML = badge._kymHoverHTML;
      document.body.appendChild(hc);

      const rect = badge.getBoundingClientRect();
      hc.style.position = "fixed";
      hc.style.zIndex = "2147483647";

      const hcRect = hc.getBoundingClientRect();
      let left = rect.left;
      if (left + hcRect.width > window.innerWidth - 8) left = window.innerWidth - hcRect.width - 8;
      hc.style.left   = `${Math.max(8, left)}px`;
      hc.style.bottom = `${window.innerHeight - rect.top + 8}px`;

      hc.addEventListener("mouseenter", () => { hc._hovering = true; });
      hc.addEventListener("mouseleave", () => {
        hc._hovering = false;
        setTimeout(() => { if (!hc._hovering) hc.remove(); }, 150);
      });
    });

    badge.addEventListener("mouseleave", () => {
      setTimeout(() => {
        const hc = document.querySelector(".kym-hover-card");
        if (hc && !hc._hovering) hc.remove();
      }, 250);
    });
  }

  // ── Core fetch + inject ─────────────────────────────────────────────────────
  async function fetchAndInject(badgeTarget, title, year, hsSlug, contentId) {
    const dedupKey = contentId ?? `${title.toLowerCase()}:${year ?? ""}`;

    if (inFlight.has(dedupKey)) {
      try {
        const data = await inFlight.get(dedupKey);
        if (data) { injectBadge(badgeTarget, data); injectHoverCard(badgeTarget, title, data); }
      } catch { /* ignore */ }
      return;
    }

    const promise = msg({ type: "GET_RATING", title, year, hsSlug, contentId, yearFromUrl: false })
      .then((res) => (res?.success ? res.data : null))
      .catch(() => null);

    inFlight.set(dedupKey, promise);
    const data = await promise;
    setTimeout(() => inFlight.delete(dedupKey), 30_000);

    if (data) { injectBadge(badgeTarget, data); injectHoverCard(badgeTarget, title, data); }
  }

  // ── TYPE A: Anchor cards ────────────────────────────────────────────────────
  // Search results, "More Like This" rows — have actual <a href="/in/movies/...">

  function findAnchorCards() {
    return [...document.querySelectorAll('a[href*="/movies/"]')].filter((a) => {
      if (a.hasAttribute(PROCESSED_ANCHOR)) return false;
      const href = a.getAttribute("href") ?? "";
      if (href.includes("/tv-shows/")) return false;
      if (!contentIdFromHref(href)) return false;
      // Skip if inside a tray card — handled by Type B
      if (a.closest('[data-testid="tray-card-default"]')) return false;
      const r = a.getBoundingClientRect();
      if (r.width < 50 || r.height < 70) return false;
      if (r.width / r.height > 2.5) return false;
      return true;
    });
  }

  async function processAnchorCard(anchor) {
    if (anchor.hasAttribute(PROCESSED_ANCHOR)) return;
    anchor.setAttribute(PROCESSED_ANCHOR, "true");

    const href      = anchor.getAttribute("href") ?? "";
    const contentId = contentIdFromHref(href);
    const hsSlug    = slugFromHref(href);
    if (!contentId) { anchor.setAttribute(PROCESSED_ANCHOR, "no-id"); return; }

    const title = extractTitleFromAnchor(anchor) ?? slugToTitle(hsSlug);
    if (!title) { anchor.setAttribute(PROCESSED_ANCHOR, "no-title"); return; }

    const year = extractYearFromContent(anchor);
    await fetchAndInject(anchor, title, year, hsSlug, contentId);
  }

  // ── TYPE B: Tray cards ──────────────────────────────────────────────────────
  // Covers BOTH carousel rows (home/browse) AND grid collection pages (/browse/...).
  // Same React component, identified by data-testid="tray-card-default".
  // Title + type extracted from aria-label on data-testid="action" div.
  // Badge injected into data-testid="hs-image" which already has position:relative.

  function findTrayCards() {
    return [...document.querySelectorAll('[data-testid="tray-card-default"]')].filter((card) => {
      if (card.hasAttribute(PROCESSED_TRAY)) return false;

      const ariaLabel = card.querySelector('[data-testid="action"]')?.getAttribute("aria-label") ?? "";

      // Portrait tray card: aria-label="Title,Movie"
      if (ariaLabel.toLowerCase().endsWith(",movie")) {
        const r = card.getBoundingClientRect();
        return r.width >= 50 && r.height >= 50;
      }

      // Landscape card: no aria-label, but has <a href*="/movies/"> inside
      // ("Continue Watching", search carousel, etc.)
      const anchor = card.querySelector('a[href*="/movies/"]');
      if (anchor) {
        const href = anchor.getAttribute("href") ?? "";
        if (href.includes("/tv-shows/")) return false;
        const r = card.getBoundingClientRect();
        return r.width >= 50 && r.height >= 50;
      }

      return false;
    });
  }

  async function processTrayCard(card) {
    if (card.hasAttribute(PROCESSED_TRAY)) return;
    card.setAttribute(PROCESSED_TRAY, "true");

    const actionDiv = card.querySelector('[data-testid="action"]');
    const ariaLabel = actionDiv?.getAttribute("aria-label") ?? "";

    let title, contentId, hsSlug;

    if (ariaLabel.toLowerCase().endsWith(",movie")) {
      // ── Portrait tray card ──────────────────────────────────────────────────
      // aria-label="Good Will Hunting,Movie" — title before the comma
      title     = ariaLabel.replace(/,Movie$/i, "").trim();
      contentId = null;
      hsSlug    = null;
    } else {
      // ── Landscape card (Continue Watching, search rows, etc.) ───────────────
      // No aria-label; title from img[alt], contentId + slug from <a href>
      const anchor = card.querySelector('a[href*="/movies/"]');
      if (!anchor) { card.setAttribute(PROCESSED_TRAY, "no-anchor"); return; }
      const href = anchor.getAttribute("href") ?? "";
      if (href.includes("/tv-shows/")) { card.setAttribute(PROCESSED_TRAY, "tv"); return; }

      contentId = contentIdFromHref(href);
      hsSlug    = slugFromHref(href);

      // Prefer img[alt] from the main card image (first hs-image), not the hover overlay
      const mainImg = card.querySelector('[data-testid="hs-image"] img[alt]') ??
                      card.querySelector('img[alt]');
      title = mainImg?.alt?.trim() ?? slugToTitle(hsSlug);
    }

    if (!title) { card.setAttribute(PROCESSED_TRAY, "no-title"); return; }

    // Badge target: first hs-image div in the card (not the hover overlay's hs-image)
    const hsImage     = card.querySelector('[data-testid="hs-image"]');
    const badgeTarget = hsImage ?? card.querySelector("article") ?? card;

    const year = extractYearFromContent(card);
    await fetchAndInject(badgeTarget, title, year, hsSlug, contentId);
  }

  // ── Observers ───────────────────────────────────────────────────────────────
  const intObsA = new IntersectionObserver(
    (entries) => entries.filter((e) => e.isIntersecting).map((e) => e.target)
      .filter((el) => !el.hasAttribute(PROCESSED_ANCHOR)).forEach(processAnchorCard),
    { rootMargin: "300px 0px", threshold: 0.05 }
  );

  const intObsB = new IntersectionObserver(
    (entries) => entries.filter((e) => e.isIntersecting).map((e) => e.target)
      .filter((el) => !el.hasAttribute(PROCESSED_TRAY)).forEach(processTrayCard),
    { rootMargin: "300px 0px", threshold: 0.05 }
  );

  function scan() {
    if (!settings.enabled) return; // Extension disabled — don't process any cards
    findAnchorCards().forEach((c) => {
      const r = c.getBoundingClientRect();
      (r.top < window.innerHeight + 300 && r.bottom > -300) ? processAnchorCard(c) : intObsA.observe(c);
    });

    findTrayCards().forEach((c) => {
      const r = c.getBoundingClientRect();
      (r.top < window.innerHeight + 300 && r.bottom > -300) ? processTrayCard(c) : intObsB.observe(c);
    });
  }

  // MutationObserver: catches SPA navigation, infinite scroll, new tiles
  let muTimer = null;
  new MutationObserver(() => {
    clearTimeout(muTimer);
    muTimer = setTimeout(scan, 400);
  }).observe(document.body, { childList: true, subtree: true });

  // Scroll fallback
  let scrollTimer = null;
  window.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(scan, 300);
  }, { passive: true });

  // Initial scans — Hotstar is a React SPA
  setTimeout(scan, 800);
  setTimeout(scan, 2000);
  setTimeout(scan, 4000);

  console.log("[LB-HS] Letterboxd Ratings for JioHotstar loaded ✓");
})();
