# J RTL — Smart RTL & BiDi Fixer for AI Platforms (Firefox MV3)

**J RTL** is a lightweight Firefox Manifest V3 extension in the **J Tools** family. It fixes right-to-left (Persian, Arabic, Hebrew, Urdu) bidirectional layout issues on supported AI chat platforms and user-defined custom sites—while keeping fenced code blocks, inline code, URLs, and LaTeX/KaTeX/MathJax formulas strictly left-to-right.

## Key Features
- **Platform-Scoped Activation**: Activates exclusively on supported AI platforms (ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Grok, Copilot, Poe, Qwen, Mistral / Le Chat, OpenRouter, Duck AI, Kimi, LMArena, Z AI) plus your own custom sites—never alters unrelated websites.
- **Zero Font Injection (Pairs with J Font)**: J RTL intentionally ships zero `@font-face` files and never overrides `font-family`. It communicates directly with **J Font** (`jtools-font@jdevloper.id`) so typography stays centralized and conflict-free.
- **Custom Sites & Manual CSS Editor**: Add any custom domain and write per-site manual CSS rules from the popup or Settings page.
- **Remote GitHub Profile Updates**: Pull updated `rtl-profiles.json` site selectors and CSS directly from GitHub without updating or reinstalling the `.xpi` package.
- **Native Firefox Theme Sync**: Automatically matches Firefox Light/Dark mode and active `browser.theme` colors.
