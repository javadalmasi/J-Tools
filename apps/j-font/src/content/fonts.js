/**
 * Applies the matching font rule as early as possible. The rule and CSS are
 * built by the background page; this script only injects the resulting style.
 */
(async () => {
  if (!/^https?:/i.test(location.href)) return;
  try {
    const response = await browser.runtime.sendMessage({
      type: "fonts:forHost",
      payload: { host: location.hostname },
    });
    if (!response?.ok || !response.data) return;
    const { rule, css } = response.data;
    if (css) {
      const style = document.createElement("style");
      style.id = "jf-font-style";
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
    }
    if (rule?.digits) {
      const convert = () => {
        const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;
            if (/^(SCRIPT|STYLE|CODE|PRE|TEXTAREA|INPUT|SELECT|KBD|SAMP)$/i.test(parent.tagName)) {
              return NodeFilter.FILTER_REJECT;
            }
            if (parent.isContentEditable) return NodeFilter.FILTER_REJECT;
            return /\d/.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
          },
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const node of nodes) {
          node.nodeValue = node.nodeValue.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
        }
      };
      let scheduled = false;
      const schedule = () => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
          scheduled = false;
          convert();
        });
      };
      schedule();
      let timer = null;
      new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(schedule, 250);
      }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    }
  } catch {
    /* the background may still be starting; the page simply keeps its font */
  }
})();
