#!/usr/bin/env node
/**
 * Add NVD CPE mappings (vendor:product) to the technology database where a
 * well-known CPE exists. Only confident mappings are written; technologies
 * without a CPE keep the field absent and the CVE check stays hidden.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DB_PATH = resolve(ROOT, "apps", "j-appdet", "src", "databases", "technologies.json");

/** our tech id -> NVD CPE 2.3 vendor:product */
const CPE = {
  wordpress: { vendor: "wordpress", product: "wordpress" },
  joomla: { vendor: "joomla", product: "joomla" },
  drupal: { vendor: "drupal", product: "drupal" },
  magento: { vendor: "magento", product: "magento" },
  prestashop: { vendor: "prestashop", product: "prestashop" },
  opencart: { vendor: "opencart", product: "opencart" },
  woocommerce: { vendor: "woocommerce", product: "woocommerce" },
  typo3: { vendor: "typo3", product: "typo3" },
  ghost: { vendor: "ghost", product: "ghost" },
  jquery: { vendor: "jquery", product: "jquery" },
  angular: { vendor: "google", product: "angular" },
  bootstrap: { vendor: "getbootstrap", product: "bootstrap" },
  php: { vendor: "php", product: "php" },
  laravel: { vendor: "laravel", product: "laravel" },
  django: { vendor: "djangoproject", product: "django" },
  ruby: { vendor: "ruby-lang", product: "ruby" },
  python: { vendor: "python", product: "python" },
  nginx: { vendor: "nginx", product: "nginx" },
  apache: { vendor: "apache", product: "http_server" },
  iis: { vendor: "microsoft", product: "internet_information_services" },
  mysql: { vendor: "mysql", product: "mysql" },
  mariadb: { vendor: "mariadb", product: "mariadb" },
  postgresql: { vendor: "postgresql", product: "postgresql" },
  mongodb: { vendor: "mongodb", product: "mongodb" },
  redis: { vendor: "redis", product: "redis" },
  memcached: { vendor: "memcached", product: "memcached" },
  elasticsearch: { vendor: "elasticsearch", product: "elasticsearch" },
  wordfence: { vendor: "wordfence", product: "wordfence" },
  elementor: { vendor: "elementor", product: "elementor" },
  nextjs: { vendor: "vercel", product: "next.js" },
  express: { vendor: "expressjs", product: "express" },
  flask: { vendor: "pallet-projects", product: "flask" },
  gitlab: { vendor: "gitlab", product: "gitlab" },
  vite: { vendor: "vitejs", product: "vite" },
  docusaurus: { vendor: "facebook", product: "docusaurus" },
  gravatar: { vendor: "automattic", product: "gravatar" },
};

const db = JSON.parse(readFileSync(DB_PATH, "utf8"));
let patched = 0;
for (const tech of db.technologies) {
  const cpe = CPE[tech.id];
  if (cpe) {
    tech.cpe = cpe;
    patched++;
  } else {
    delete tech.cpe;
  }
}
writeFileSync(DB_PATH, JSON.stringify(db, null, 2) + "\n");
console.log(`CPE mapped for ${patched}/${db.technologies.length} technologies.`);
