// SingleFile pre-load hook. Only decline optional cookies on a known banner.
(() => {
  if (window !== window.top) return;
  const banners = [
    "#onetrust-banner-sdk",
    "#CybotCookiebotDialog",
    "#zdf-cmp-consent-sdk",
    "#didomi-host",
    ".cookie-consent-banner",
  ];
  const reject =
    /^(reject all( cookies)?|decline all( cookies)?|necessary only|only necessary( cookies)?|alle ablehnen|ablehnen|nur notwendige( cookies)?|tout refuser|rechazar todo|rejeitar tudo)$/i;
  function start() {
    let attempts = 0;
    const timer = setInterval(() => {
      if (++attempts >= 25) clearInterval(timer);
      for (const banner of document.querySelectorAll(banners.join(","))) {
        for (const button of banner.querySelectorAll("button")) {
          if (
            button.disabled ||
            button.form ||
            button.closest("a,form") ||
            !button.getClientRects().length ||
            getComputedStyle(button).visibility !== "visible"
          )
            continue;
          const text = button.innerText.trim().replace(/\s+/g, " ");
          const label = button.getAttribute("aria-label");
          if (!reject.test(text) || (label && !reject.test(label.trim())))
            continue;
          clearInterval(timer);
          button.click();
          return;
        }
      }
    }, 200);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else start();
})();
