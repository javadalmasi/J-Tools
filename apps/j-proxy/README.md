# J Proxy

**J Proxy** is a privacy-first SOCKS5 / HTTP / HTTPS proxy manager for Firefox — part of the **J Tools** family.

## Features

- **Smart Split Tunneling & Global Modes**: Switch effortlessly between Direct, Smart per-domain rules, and Global Proxy routing via Firefox's `browser.proxy.onRequest` API.
- **SOCKS5 Remote DNS Protection**: Routes DNS queries through SOCKS5 (`proxyDNS: true`) to prevent DNS leaks.
- **Multiple Proxy Profiles**: Create, edit, and switch between SOCKS5, SOCKS4, HTTP, and HTTPS endpoints.
- **Local & Custom Bypass Lists**: Automatically bypasses `localhost`, `127.0.0.1`, `*.local`, and RFC1918 private LAN subnets, plus customizable bypass domains.
- **Native Firefox UI & Theme Sync**: Matches Firefox's native toolbar popover and `about:preferences` layout, syncing automatically with Dark/Light mode and active Firefox theme colors.

## Install in Firefox

Load `apps/j-proxy/manifest.json` via `about:debugging#/runtime/this-firefox` or install the built `.xpi` package from `dist/`.

## License

MIT License.
