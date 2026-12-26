// Serialized inside the opaque sandbox. Keep all dependencies local.
export function replay(Reader) {
  const send = (message) => parent.postMessage("naan:" + message, "*");
  const modal = 'dialog,[role="dialog"],[aria-modal="true"]';
  const known =
    "#zdf-cmp-consent-sdk,#onetrust-consent-sdk,#onetrust-banner-sdk,#CybotCookiebotDialog,#CybotCookiebotDialogBodyUnderlay,#didomi-host,#cookie-law-info-bar,.cookie-consent-banner,#custom-floating-video.custom-mini-video";
  const backdrops =
    ".modal-backdrop,.ot-fade-in.onetrust-pc-dark-filter,.popup-overlay,.modal-overlay,.cookie-overlay";
  const protectedContent = 'main,article,[role="main"]';
  function safe(el) {
    return (
      el &&
      el !== document.body &&
      el !== document.documentElement &&
      !el.matches(protectedContent) &&
      !el.querySelector(protectedContent)
    );
  }
  function floating(el) {
    return (
      el.matches(modal) ||
      ["fixed", "sticky"].includes(getComputedStyle(el).position)
    );
  }
  function unlock() {
    for (const el of [document.documentElement, document.body]) {
      el.classList.remove(
        "block-page-scroll",
        "modal-open",
        "no-scroll",
        "noscroll",
        "scroll-locked",
      );
      const css = getComputedStyle(el);
      if (
        ["hidden", "clip"].includes(css.overflowY) ||
        css.position === "fixed"
      ) {
        if (css.position === "fixed")
          el.style.setProperty("position", "static", "important");
        el.style.setProperty(
          "overflow-y",
          el === document.body ? "visible" : "auto",
          "important",
        );
        el.style.setProperty("height", "auto", "important");
        el.style.setProperty("max-height", "none", "important");
      }
    }
  }
  function clean() {
    const targets = new Set(document.querySelectorAll(known));
    for (const el of document.querySelectorAll(
      modal +
        ',[class*="cookie" i],[id*="cookie" i],[class*="consent" i],[id*="consent" i],[class*="popup" i],[class*="newsletter" i],[class*="modal" i],[class*="privacy-banner" i],[style*="fixed" i]',
    )) {
      if (!floating(el) || !safe(el)) continue;
      const label =
        el.id + " " + el.className + " " + el.textContent.slice(0, 1200);
      const popup =
        el.matches(modal) ||
        /popup|modal|newsletter|overlay/i.test(el.id + " " + el.className);
      if (
        /cookie|consent|datenschutz|privacy[- ](?:banner|choices)/i.test(
          label,
        ) ||
        (popup && /newsletter|sign up|subscribe/i.test(label))
      )
        targets.add(el);
    }
    let removed = false;
    for (const el of targets)
      if (safe(el)) {
        el.remove();
        removed = true;
      }
    if (removed) {
      for (const el of document.querySelectorAll(backdrops))
        if (safe(el) && !el.textContent.trim()) el.remove();
      unlock();
    }
  }
  function article() {
    const copy = document.cloneNode(true);
    copy.querySelectorAll("script,style").forEach((el) => el.remove());
    const result = new Reader(copy, {
      serializer: (node) => node,
      charThreshold: 100,
    }).parse();
    if (!result || result.textContent.trim().length < 80) return false;
    const main = document.createElement("main");
    if (
      result.title &&
      result.content.querySelector("h1")?.textContent.trim() !== result.title
    ) {
      const title = document.createElement("h1");
      title.textContent = result.title;
      main.append(title);
    }
    main.append(result.content);
    main.querySelectorAll("style,script").forEach((el) => el.remove());
    for (const el of [
      document.documentElement,
      document.body,
      ...main.querySelectorAll("[style]"),
    ])
      el.removeAttribute("style");
    document.querySelectorAll("style").forEach((el) => el.remove());
    const style = document.createElement("style");
    style.textContent = `
      body{margin:0;background:#fffdf7;color:#182641;font:clamp(18px,2vw,21px)/1.68 Georgia,serif;overflow-wrap:anywhere}
      main{max-width:65ch;margin:auto;padding:2em 6vw 6em}
      h1,h2,h3{line-height:1.18;text-wrap:balance}
      h1{font-size:1.85em;margin-top:0}
      img,video,svg{max-width:100%;height:auto}
      table,pre{display:block;overflow:auto;max-width:100%}
      blockquote{margin:1em 0;border-left:3px solid #ffc85a;padding-left:1em}
      figure{margin:1.5em 0} figcaption{font-size:.85em}
    `;
    document.head.append(style);
    document.body.replaceChildren(main);
    return true;
  }
  let picking = false,
    highlighted;
  const history = [];
  function target(el) {
    for (
      let node = el;
      node && node !== document.body;
      node = node.parentElement
    )
      if (floating(node) && safe(node)) return node;
    return safe(el) ? el : null;
  }
  function highlight(el) {
    highlighted?.removeAttribute("data-naan-target");
    highlighted = el;
    highlighted?.setAttribute("data-naan-target", "");
  }
  function toggle(value) {
    picking = value;
    highlight(null);
    send(value ? "picking" : "idle");
  }
  addEventListener("message", (e) => {
    if (e.source !== parent) return;
    if (e.data === "naan:zap") toggle(!picking);
    if (e.data === "naan:undo") {
      toggle(false);
      history.pop()?.();
      if (!history.length) send("empty");
    }
  });
  addEventListener("keydown", (e) => {
    if (picking && e.key === "Escape") {
      e.preventDefault();
      toggle(false);
    }
  });
  addEventListener("pointermove", (e) => {
    if (picking) highlight(target(e.target));
  });
  addEventListener(
    "click",
    (e) => {
      if (!picking) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const el = target(e.target);
      if (!el) return;
      toggle(false);
      const roots = [document.documentElement, document.body].map((node) => [
        node,
        node.className,
        node.style.cssText,
      ]);
      const marker = document.createComment("");
      el.replaceWith(marker);
      unlock();
      history.push(() => {
        marker.replaceWith(el);
        for (const [node, name, style] of roots) {
          node.className = name;
          node.style.cssText = style;
        }
      });
      send("undo");
    },
    true,
  );
  addEventListener("DOMContentLoaded", () => {
    clean();
    if (Reader) {
      try {
        if (!article()) send("fallback");
      } catch {
        send("fallback");
      }
    }
    const style = document.createElement("style");
    style.textContent =
      "[data-naan-target]{outline:3px solid #d84633!important;outline-offset:-3px!important;cursor:crosshair!important}";
    document.head.append(style);
  });
}
