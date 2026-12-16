/**
 * J Tools — Local Development Server & Interactive Firefox Extension Workbench.
 *
 * Serves:
 *  - `/`                         Interactive Firefox Extension Preview Workbench (all 8 extensions)
 *  - `/api/extensions`           Live metadata read from each `apps/<slug>/manifest.json` + `.xpi` build info
 *  - `/dist/*.xpi`               Built Firefox `.xpi` extension packages & SHA256SUMS
 *  - `/apps/:app/src/...`        Extension files; injects `/workbench/shim.js` ONLY when `?preview=1`
 *                                is requested on popup/options/studio HTML so the actual extension source
 *                                files remain 100% pure Firefox MV3.
 */

import fs from "node:fs";
import path from "node:path";
import dns from "node:dns/promises";
import tls from "node:tls";
import express from "express";
import {
  extractRadarScanUuid,
  normalizeTargetInput,
  parseRadarScanResult,
} from "./apps/j-appdet/src/modules/radar.js";
import { detectTechnologies } from "./apps/j-appdet/src/modules/engine.js";
import { lookupIP, normalizeAsn } from "./apps/j-flag/src/modules/ipdb.js";
import { parseIP, isPrivateIP, isLoopback } from "./apps/j-flag/src/core/utils/ip.js";
import { normalizeMediaInput } from "./apps/j-social/src/modules/social.js";

const ROOT = process.cwd();
const PORT = Number(process.env.PORT || 3000);
const APPS_DIR = path.join(ROOT, "apps");
const DIST_DIR = path.join(ROOT, "dist");
const WORKBENCH_DIR = path.join(ROOT, "workbench");

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "256kb" }));

/** Read manifest metadata for all independent extensions under `apps/`. */
function loadExtensions() {
  if (!fs.existsSync(APPS_DIR)) return [];
  const entries = fs
    .readdirSync(APPS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const list = [];
  for (const slug of entries) {
    const manifestPath = path.join(APPS_DIR, slug, "manifest.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const version = m.version || "1.0.0";
      const svgRel = "src/assets/icons/icon.svg";
      const hasSvg = fs.existsSync(path.join(APPS_DIR, slug, svgRel));
      const iconRel = hasSvg
        ? svgRel
        : m.icons?.["96"] || m.icons?.["48"] || "src/assets/icons/icon-48.png";
      const popupRel = m.action?.default_popup || "src/popup/index.html";
      const optionsRel = m.options_ui?.page || "src/options/index.html";
      const studioRel = "src/studio/index.html";
      const hasStudio = fs.existsSync(path.join(APPS_DIR, slug, studioRel));
      const xpiFilename = `${slug}-${version}.xpi`;
      const hasXpi = fs.existsSync(path.join(DIST_DIR, xpiFilename));

      list.push({
        slug,
        id: m.browser_specific_settings?.gecko?.id || slug,
        name: m.name || slug,
        version,
        description: m.description || "",
        permissions: m.permissions || [],
        icon: `/apps/${slug}/${iconRel}`,
        popupUrl: `/apps/${slug}/${popupRel}?preview=1`,
        optionsUrl: `/apps/${slug}/${optionsRel}?preview=1`,
        studioUrl: hasStudio ? `/apps/${slug}/${studioRel}?preview=1` : null,
        xpiFilename: hasXpi ? xpiFilename : null,
        xpiUrl: hasXpi ? `/dist/${xpiFilename}` : null,
      });
    } catch (err) {
      console.error(`Failed to read manifest for ${slug}:`, err.message);
    }
  }
  return list;
}

function probeTlsCertificate(hostname) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({}), 3000);
    try {
      const socket = tls.connect(
        { host: hostname, port: 443, servername: hostname, rejectUnauthorized: false },
        () => {
          clearTimeout(timer);
          try {
            const cert = socket.getPeerCertificate();
            const proto = socket.getProtocol?.() || "TLSv1.3";
            socket.end();
            resolve({
              protocol: proto,
              issuer: cert?.issuer?.O || cert?.issuer?.CN || "",
              subjectName: cert?.subject?.CN || hostname,
              validFrom: cert?.valid_from ? new Date(cert.valid_from).toISOString().slice(0, 10) : "",
              validTo: cert?.valid_to ? new Date(cert.valid_to).toISOString().slice(0, 10) : "",
            });
          } catch {
            socket.destroy();
            resolve({});
          }
        },
      );
      socket.on("error", () => {
        clearTimeout(timer);
        resolve({});
      });
    } catch {
      clearTimeout(timer);
      resolve({});
    }
  });
}

let cachedTechDb = null;
function getLocalTechDb() {
  if (!cachedTechDb) {
    cachedTechDb = JSON.parse(
      fs.readFileSync(path.join(APPS_DIR, "j-appdet/src/databases/technologies.json"), "utf8"),
    );
  }
  return cachedTechDb;
}

app.get("/api/extensions", (_req, res) => {
  res.json({ extensions: loadExtensions() });
});

app.post("/api/radar-scan", async (req, res) => {
  try {
    const target = String(req.body?.target || "").trim();
    const accountId = String(req.body?.accountId || "").trim();
    const apiToken = String(req.body?.apiToken || "").trim();
    const scanUuid = extractRadarScanUuid(target);
    const { url, host } = scanUuid ? { url: "", host: "" } : normalizeTargetInput(target);

    // 1. Authenticated Cloudflare URL Scanner v2 when user supplies Account ID + Token
    if (accountId && apiToken) {
      const authHeaders = { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" };
      if (scanUuid) {
        const cfRes = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/urlscanner/v2/result/${scanUuid}`,
          { headers: authHeaders },
        );
        if (cfRes.ok) {
          return res.json(parseRadarScanResult(await cfRes.json(), { scanUuid }));
        }
      } else if (host) {
        const searchRes = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/urlscanner/v2/search?q=page.domain:${encodeURIComponent(host)}&limit=1`,
          { headers: authHeaders },
        );
        if (searchRes.ok) {
          const sj = await searchRes.json();
          const uuid = sj?.results?.[0]?.task?.uuid;
          if (uuid) {
            const detail = await fetch(
              `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/urlscanner/v2/result/${uuid}`,
              { headers: authHeaders },
            );
            if (detail.ok) return res.json(parseRadarScanResult(await detail.json(), { scanUuid: uuid, host, url }));
          }
        }
      }
    }

    // 2. If only a Radar Scan UUID is given without credentials, return summary link + clear note
    if (scanUuid && !host) {
      return res.json(
        parseRadarScanResult(
          {
            source: "Cloudflare Radar URL Scanner",
            requiresCfCreds: true,
            uuid: scanUuid,
            domain: "radar.cloudflare.com",
            finalUrl: `https://radar.cloudflare.com/scan/${scanUuid}/summary`,
            verdict: { malicious: false, phishing: false },
          },
          { scanUuid },
        ),
      );
    }

    if (!host) {
      return res.status(400).json({ error: "Valid domain, URL, or Cloudflare Radar Scan UUID required." });
    }

    // 3. Real live DNS + TLS + HTTP + local Wappalyzer 6.12.11 domain probe
    const [a, aaaa, ns, mx, txt, tlsInfo] = await Promise.all([
      dns.resolve4(host).catch(() => []),
      dns.resolve6(host).catch(() => []),
      dns.resolveNs(host).catch(() => []),
      dns.resolveMx(host).catch((_) => []).then((rows) => rows.map((r) => `${r.exchange} (prio ${r.priority})`)),
      dns.resolveTxt(host).catch(() => []).then((rows) => rows.map((r) => r.join("")).slice(0, 4)),
      probeTlsCertificate(host),
    ]);

    let finalUrl = url;
    let statusCode = null;
    const headers = {};
    let html = "";
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4500);
      const pageRes = await fetch(url, { redirect: "follow", signal: ctrl.signal });
      clearTimeout(t);
      finalUrl = pageRes.url || url;
      statusCode = pageRes.status;
      pageRes.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      html = (await pageRes.text()).slice(0, 250000);
    } catch {
      // Ignore unreachable site or timeout
    }

    const techRes = detectTechnologies(getLocalTechDb(), {
      url: finalUrl,
      headers,
      html,
      scriptUrls: [],
      linkUrls: [],
      meta: [],
      cookieNames: [],
      globals: [],
    });

    const geo = a[0] ? lookupIP(a[0]) : null;

    return res.json(
      parseRadarScanResult(
        {
          source: "Cloudflare Radar + Live DNS/TLS/Wappalyzer Probe",
          domain: host,
          finalUrl,
          statusCode,
          network: {
            ip: a[0] || "",
            ipv6: aaaa[0] || "",
            asn: geo?.asn || "",
            asOrg: geo?.org || "",
            country: geo?.cc && geo.cc !== "LOCAL" ? geo.cc : "",
            server: headers.server || "",
          },
          tls: tlsInfo,
          dns: { a, aaaa, ns, mx, txt },
          headers,
          stats: {
            totalRequests: statusCode ? 1 : 0,
            transferBytes: Buffer.byteLength(html, "utf8"),
            uniqueDomains: 1,
            uniqueIps: a.length + aaaa.length,
          },
          technologies: techRes.technologies.slice(0, 18),
        },
        { host, url, scanUuid },
      ),
    );
  } catch (err) {
    res.status(500).json({ error: err?.message || "Radar scan failed." });
  }
});

async function fetchWithTimeout(url, timeoutMs = 3500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}

function extractOgMeta(html, key) {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, "i");
  return (re1.exec(html)?.[1] || re2.exec(html)?.[1] || "").trim();
}

app.get("/api/asn-lookup", async (req, res) => {
  const ip = String(req.query.ip || "").trim();
  const parsed = parseIP(ip);
  if (!parsed) return res.status(400).json({ error: "Valid IP required." });

  const local = lookupIP(ip);
  if (local.isPrivate || (local.asn && local.cc !== "ZZ")) {
    return res.json(local);
  }

  let { cc, asn, org } = local;
  try {
    const [ripeRes, ipwhoRes] = await Promise.allSettled([
      fetchWithTimeout(`https://stat.ripe.net/data/prefix-overview/data.json?resource=${encodeURIComponent(ip)}`, 3000),
      fetchWithTimeout(`https://ipwho.is/${encodeURIComponent(ip)}`, 3000),
    ]);
    if (ripeRes.status === "fulfilled" && ripeRes.value.ok) {
      const rj = await ripeRes.value.json();
      const firstAsn = rj?.data?.asns?.[0];
      if (firstAsn?.asn && !asn) asn = `AS${firstAsn.asn}`;
      if (firstAsn?.holder && !org) org = firstAsn.holder;
    }
    if (ipwhoRes.status === "fulfilled" && ipwhoRes.value.ok) {
      const iw = await ipwhoRes.value.json();
      if (iw?.country_code && (!cc || cc === "ZZ")) cc = String(iw.country_code).toUpperCase();
      const norm = iw?.connection?.asn ? normalizeAsn(String(iw.connection.asn)) : null;
      if (norm && !asn) asn = norm.label;
      if ((iw?.connection?.org || iw?.connection?.isp) && !org) org = iw.connection.org || iw.connection.isp;
    }
  } catch {
    // Preserve offline fallback cleanly
  }
  return res.json({ ip, valid: true, isPrivate: false, cc: cc || "ZZ", asn: asn || "", org: org || "" });
});

app.get("/api/social-meta", async (req, res) => {
  const rawUrl = String(req.query.url || "").trim();
  const base = normalizeMediaInput(rawUrl);
  if (!base) return res.status(400).json({ error: "Valid video URL required." });

  let enriched = { ...base };
  try {
    if (base.platform === "aparat" && base.videoId) {
      const r = await fetchWithTimeout(`https://www.aparat.com/etc/api/video/videohash/${encodeURIComponent(base.videoId)}`, 3500);
      if (r.ok) {
        const j = await r.json();
        const v = j?.video;
        if (v) {
          enriched = {
            ...enriched,
            title: v.title || enriched.title,
            creator: v.sender_name || v.username || enriched.creator,
            poster: v.big_poster || v.small_poster || enriched.poster,
            src: v.file_link || enriched.src,
            durationSec: Number(v.duration) || enriched.durationSec,
          };
        }
      }
    } else if (base.platform === "youtube") {
      const r = await fetchWithTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(base.sourceUrl)}&format=json`, 3500);
      if (r.ok) {
        const j = await r.json();
        enriched = {
          ...enriched,
          title: j.title || enriched.title,
          creator: j.author_name || enriched.creator,
          poster: (j.thumbnail_url || "").replace(/hqdefault\.jpg$/, "maxresdefault.jpg") || enriched.poster,
        };
      }
    } else if (base.platform === "vimeo") {
      const r = await fetchWithTimeout(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(base.sourceUrl)}`, 3500);
      if (r.ok) {
        const j = await r.json();
        enriched = {
          ...enriched,
          title: j.title || enriched.title,
          creator: j.author_name || enriched.creator,
          poster: j.thumbnail_url || enriched.poster,
          durationSec: Number(j.duration) || enriched.durationSec,
        };
      }
    } else if (/^https?:\/\//i.test(base.sourceUrl)) {
      const r = await fetchWithTimeout(base.sourceUrl, 3500);
      if (r.ok) {
        const html = (await r.text()).slice(0, 120000);
        const ogTitle = extractOgMeta(html, "og:title") || /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.trim();
        const ogImage = extractOgMeta(html, "og:image");
        enriched = {
          ...enriched,
          title: ogTitle || enriched.title,
          poster: ogImage || enriched.poster,
        };
      }
    }
  } catch {
    // Return base normalized object with offline posterFallback
  }
  return res.json({ ok: true, item: enriched });
});

app.get("/api/social-suggest", async (req, res) => {
  const title = String(req.query.title || "").trim().slice(0, 60);
  if (!title) return res.json({ ok: true, items: [] });
  try {
    const r = await fetchWithTimeout(
      `https://www.aparat.com/etc/api/videoBySearch/text/${encodeURIComponent(title)}/perpage/6`,
      3000,
    );
    if (!r.ok) return res.json({ ok: true, items: [] });
    const data = await r.json();
    const rows = Array.isArray(data?.videobysearch) ? data.videobysearch : [];
    const items = rows
      .filter((row) => row?.uid && row?.title)
      .map((row) => ({
        id: `aparat-s-${row.uid}`,
        platform: "aparat",
        videoId: row.uid,
        title: row.title,
        creator: row.sender_name || row.username || "Aparat",
        sourceUrl: `https://www.aparat.com/v/${row.uid}`,
        embedUrl: `https://www.aparat.com/video/video/embed/videohash/${row.uid}/vt/frame`,
        src: row.file_link || `https://www.aparat.com/v/${row.uid}`,
        poster: row.big_poster || row.small_poster || "",
        posterFallback: "",
        durationSec: Number(row.duration) || 0,
        fromRemote: true,
      }));
    return res.json({ ok: true, items });
  } catch {
    return res.json({ ok: true, items: [] });
  }
});

/**
 * Intercept extension popup/options/studio HTML when `?preview=1` is passed so the real
 * extension HTML, CSS, and JS modules execute inside the preview iframe with a
 * WebExtension `browser.*` shim injected before `<script type="module"...>`.
 */
app.get("/apps/:slug/src/:view(popup|options|studio)/index.html", (req, res, next) => {
  if (req.query.preview !== "1") return next();
  const slug = String(req.params.slug || "").replace(/[^a-z0-9-]/gi, "");
  const view = req.params.view;
  const htmlPath = path.join(APPS_DIR, slug, "src", view, "index.html");
  if (!fs.existsSync(htmlPath)) return res.status(404).send("Extension page not found");

  let html = fs.readFileSync(htmlPath, "utf8");
  const shimTag = `<script src="/workbench/shim.js?app=${encodeURIComponent(slug)}&view=${encodeURIComponent(view)}"></script>\n    `;
  if (html.includes('<script type="module"')) {
    html = html.replace('<script type="module"', shimTag + '<script type="module"');
  } else {
    html = html.replace("</body>", `${shimTag}</body>`);
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
});

app.use(
  "/dist",
  express.static(DIST_DIR, {
    etag: false,
    maxAge: 0,
    setHeaders(res, filePath) {
      if (filePath.endsWith(".xpi")) {
        res.setHeader("Content-Type", "application/x-xpinstall");
        res.setHeader("Content-Disposition", `attachment; filename="${path.basename(filePath)}"`);
      }
    },
  }),
);
app.use("/workbench", express.static(WORKBENCH_DIR, { etag: false, maxAge: 0 }));
app.use("/apps", express.static(APPS_DIR, { etag: false, maxAge: 0 }));
app.use("/_assets", express.static(path.join(ROOT, "_assets")));
app.use("/_shared", express.static(path.join(ROOT, "_shared")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(WORKBENCH_DIR, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`J Tools Firefox Extension Workbench running on http://localhost:${PORT}`);
});
