/**
 * J ADS Blocker — filter list catalog.
 * Entries mirror the AdGuard extension subscription catalog
 * (names, groups and update URLs); EasyList/EasyPrivacy/Persian lists
 * are extra presets. "bundled" entries ship inside the XPI.
 */

export const BUNDLED_LISTS = [
  {
    "id": "adguard_2",
    "file": "src/filters/adguard_2.txt",
    "defaultEnabled": true
  },
  {
    "id": "adguard_3",
    "file": "src/filters/adguard_3.txt",
    "defaultEnabled": true
  },
  {
    "id": "adguard_4",
    "file": "src/filters/adguard_4.txt",
    "defaultEnabled": true
  },
  {
    "id": "adguard_10",
    "file": "src/filters/adguard_10.txt",
    "defaultEnabled": true
  },
  {
    "id": "adguard_11",
    "file": "src/filters/adguard_11.txt",
    "defaultEnabled": false
  },
  {
    "id": "adguard_17",
    "file": "src/filters/adguard_17.txt",
    "defaultEnabled": true
  },
  {
    "id": "adguard_18",
    "file": "src/filters/adguard_18.txt",
    "defaultEnabled": false
  },
  {
    "id": "adguard_19",
    "file": "src/filters/adguard_19.txt",
    "defaultEnabled": false
  },
  {
    "id": "adguard_21",
    "file": "src/filters/adguard_21.txt",
    "defaultEnabled": false
  },
  {
    "id": "adguard_22",
    "file": "src/filters/adguard_22.txt",
    "defaultEnabled": false
  },
  {
    "id": "persian-blocker",
    "file": "src/filters/persian-blocker.txt",
    "defaultEnabled": true
  }
];

export const FILTER_CATALOG = [
 {
  "id": "adguard_1",
  "filterId": 1,
  "name": "AdGuard Russian filter",
  "description": "Filter that enables ad blocking on websites in the Russian language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/1.txt",
  "trust": "full"
 },
 {
  "id": "adguard_2",
  "filterId": 2,
  "name": "AdGuard Base filter",
  "description": "EasyList + AdGuard Base filter. This filter is necessary for quality ad blocking.",
  "group": "Ad blocking",
  "groupId": 1,
  "url": "https://filters.adtidy.org/extension/firefox/filters/2.txt",
  "trust": "full"
 },
 {
  "id": "adguard_3",
  "filterId": 3,
  "name": "AdGuard Tracking Protection filter",
  "description": "The most comprehensive list of various online counters and web analytics tools. Use this filter, if you do not want your actions on the Internet to be tracked.",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://filters.adtidy.org/extension/firefox/filters/3.txt",
  "trust": "full"
 },
 {
  "id": "adguard_4",
  "filterId": 4,
  "name": "AdGuard Social Media filter",
  "description": "Filter for social media widgets (\"Like\" buttons and such).",
  "group": "Social widgets",
  "groupId": 3,
  "url": "https://filters.adtidy.org/extension/firefox/filters/4.txt",
  "trust": "full"
 },
 {
  "id": "adguard_5",
  "filterId": 5,
  "name": "AdGuard Experimental filter",
  "description": "Filter designed to test certain hazardous filtering rules before they are added to the basic filters.",
  "group": "Other",
  "groupId": 6,
  "url": "https://filters.adtidy.org/extension/firefox/filters/5.txt",
  "trust": "full"
 },
 {
  "id": "adguard_6",
  "filterId": 6,
  "name": "AdGuard German filter",
  "description": "EasyList Germany + AdGuard German filter. Filter list that specifically removes ads on websites in the German language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/6.txt",
  "trust": "full"
 },
 {
  "id": "adguard_7",
  "filterId": 7,
  "name": "AdGuard Japanese filter",
  "description": "Filter that enables ad blocking on websites in the Japanese language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/7.txt",
  "trust": "full"
 },
 {
  "id": "adguard_8",
  "filterId": 8,
  "name": "AdGuard Dutch filter",
  "description": "EasyList Dutch + AdGuard Dutch filter. Filter list that specifically removes ads on websites in the Dutch language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/8.txt",
  "trust": "full"
 },
 {
  "id": "adguard_9",
  "filterId": 9,
  "name": "AdGuard Spanish/Portuguese filter",
  "description": "Filter list that specifically removes ads on websites in Spanish, Portuguese, and Brazilian Portuguese languages.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/9.txt",
  "trust": "full"
 },
 {
  "id": "adguard_10",
  "filterId": 10,
  "name": "Filter unblocking search ads and self-promotion",
  "description": "Filter that unblocks search ads in Google, DuckDuckGo, Bing, or Yahoo and self-promotion on websites.",
  "group": "Other",
  "groupId": 6,
  "url": "https://filters.adtidy.org/extension/firefox/filters/10.txt",
  "trust": "full"
 },
 {
  "id": "adguard_11",
  "filterId": 11,
  "name": "AdGuard Mobile Ads filter",
  "description": "Filter for all known mobile ad networks. Useful for mobile devices.",
  "group": "Ad blocking",
  "groupId": 1,
  "url": "https://filters.adtidy.org/extension/firefox/filters/11.txt",
  "trust": "full"
 },
 {
  "id": "adguard_13",
  "filterId": 13,
  "name": "AdGuard Turkish filter",
  "description": "Filter list that specifically removes ads on websites in the Turkish language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/13.txt",
  "trust": "full"
 },
 {
  "id": "adguard_14",
  "filterId": 14,
  "name": "AdGuard Annoyances filter",
  "description": "Blocks irritating elements on web pages including cookie notices, third-party widgets and in-page pop-ups. Contains the following AdGuard filters: Cookie Notices, Popups, Mobile Ap",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://filters.adtidy.org/extension/firefox/filters/14.txt",
  "trust": "full"
 },
 {
  "id": "adguard_15",
  "filterId": 15,
  "name": "AdGuard DNS filter",
  "description": "Filter composed of several other filters (AdGuard Base filter, Social Media filter, Tracking Protection filter, Mobile Ads filter, EasyList and EasyPrivacy) and simplified specific",
  "group": "Other",
  "groupId": 6,
  "url": "https://filters.adtidy.org/extension/firefox/filters/15.txt",
  "trust": "full"
 },
 {
  "id": "adguard_16",
  "filterId": 16,
  "name": "AdGuard French filter",
  "description": "Liste FR + AdGuard French filter. Filter list that specifically removes ads on websites in the French language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/16.txt",
  "trust": "full"
 },
 {
  "id": "adguard_17",
  "filterId": 17,
  "name": "AdGuard URL Tracking filter",
  "description": "Filter that enhances privacy by removing tracking parameters from URLs.",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://filters.adtidy.org/extension/firefox/filters/17.txt",
  "trust": "full"
 },
 {
  "id": "adguard_18",
  "filterId": 18,
  "name": "AdGuard Cookie Notices filter",
  "description": "Blocks cookie notices on web pages.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://filters.adtidy.org/extension/firefox/filters/18.txt",
  "trust": "full"
 },
 {
  "id": "adguard_19",
  "filterId": 19,
  "name": "AdGuard Popups filter",
  "description": "Blocks all kinds of pop-ups that are not necessary for websites' operation according to our Filter policy.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://filters.adtidy.org/extension/firefox/filters/19.txt",
  "trust": "full"
 },
 {
  "id": "adguard_20",
  "filterId": 20,
  "name": "AdGuard Mobile App Banners filter",
  "description": "Blocks irritating banners that promote mobile apps of websites.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://filters.adtidy.org/extension/firefox/filters/20.txt",
  "trust": "full"
 },
 {
  "id": "adguard_21",
  "filterId": 21,
  "name": "AdGuard Other Annoyances filter",
  "description": "Blocks irritating elements that do not fall under popular categories of annoyances, such as website promotional offers and restrictions on copying and text selection.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://filters.adtidy.org/extension/firefox/filters/21.txt",
  "trust": "full"
 },
 {
  "id": "adguard_22",
  "filterId": 22,
  "name": "AdGuard Widgets filter",
  "description": "Blocks annoying third-party widgets: online assistants, live support chats, etc.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://filters.adtidy.org/extension/firefox/filters/22.txt",
  "trust": "full"
 },
 {
  "id": "adguard_23",
  "filterId": 23,
  "name": "AdGuard Ukrainian filter",
  "description": "Filter that enables ad blocking on websites in the Ukrainian language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/23.txt",
  "trust": "full"
 },
 {
  "id": "adguard_25",
  "filterId": 25,
  "name": "AdGuard Mail Tracking Protection filter",
  "description": "This filter blocks tracking pixels in email clients.",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://filters.adtidy.org/extension/firefox/filters/25.txt",
  "trust": "full"
 },
 {
  "id": "adguard_26",
  "filterId": 26,
  "name": "AdGuard Italian filter",
  "description": "EasyList Italy + AdGuard Italian filter. Filter list that specifically removes ads on websites in the Italian language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/26.txt",
  "trust": "full"
 },
 {
  "id": "adguard_27",
  "filterId": 27,
  "name": "AdGuard Polish filter",
  "description": "Official Polish filters for AdBlock, uBlock Origin & AdGuard + AdGuard Polish filter. Filter list that specifically removes ads on websites in the Polish language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/27.txt",
  "trust": "full"
 },
 {
  "id": "adguard_101",
  "filterId": 101,
  "name": "EasyList",
  "description": "EasyList is the primary subscription that removes adverts from web pages in English. Already included in AdGuard Base filter.",
  "group": "Ad blocking",
  "groupId": 1,
  "url": "https://easylist-downloads.adblockplus.org/easylist.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_102",
  "filterId": 102,
  "name": "ABPindo",
  "description": "Additional filter list for websites in Indonesian and Malay.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/ABPindo/indonesianadblockrules/master/subscriptions/abpindo.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_103",
  "filterId": 103,
  "name": "Bulgarian list",
  "description": "Additional filter list for websites in Bulgarian.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://stanev.org/abp/adblock_bg.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_104",
  "filterId": 104,
  "name": "EasyList China",
  "description": "Additional filter list for websites in Chinese. Already included in AdGuard Chinese filter.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/easylist/easylistchina/master/easylistchina.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_105",
  "filterId": 105,
  "name": "EasyList Czech and Slovak",
  "description": "Additional filter list for websites in Czech and Slovak.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/tomasko126/easylistczechandslovak/master/filters.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_106",
  "filterId": 106,
  "name": "EasyList Dutch",
  "description": "Additional filter list for websites in Dutch. Already included in AdGuard Dutch filter.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/easylistdutch.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_107",
  "filterId": 107,
  "name": "EasyList Germany",
  "description": "Additional filter list for websites in German. Already included in AdGuard German filter.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist.to/easylistgermany/easylistgermany.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_108",
  "filterId": 108,
  "name": "EasyList Hebrew",
  "description": "Additional filter list for websites in Hebrew.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/easylist/EasyListHebrew/master/EasyListHebrew.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_109",
  "filterId": 109,
  "name": "EasyList Italy",
  "description": "Additional filter list for websites in Italian.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/easylistitaly.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_110",
  "filterId": 110,
  "name": "EasyList Lithuania",
  "description": "Additional filter list for websites in Lithuanian.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/EasyList-Lithuania/easylist_lithuania/master/easylistlithuania.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_111",
  "filterId": 111,
  "name": "Latvian List",
  "description": "Additional filter list for websites in Latvian.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/Latvian-List/adblock-latvian/master/lists/latvian-list.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_112",
  "filterId": 112,
  "name": "Liste AR",
  "description": "Additional filter list for websites in Arabic.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/Liste_AR.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_113",
  "filterId": 113,
  "name": "Liste FR",
  "description": "Additional filter list for websites in French. Already included in AdGuard French filter.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/liste_fr.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_114",
  "filterId": 114,
  "name": "ROList",
  "description": "Additional filter list for websites in Romanian.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://www.zoso.ro/pages/rolist.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_118",
  "filterId": 118,
  "name": "EasyPrivacy",
  "description": "Privacy protection supplement for EasyList.",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://easylist.to/easylist/easyprivacy.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_119",
  "filterId": 119,
  "name": "Icelandic ABP List",
  "description": "Additional filter list for websites in Icelandic.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/brave/adblock-lists/refs/heads/master/custom/is.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_120",
  "filterId": 120,
  "name": "AdBlockID",
  "description": "Additional filter list for websites in Indonesian and Malay.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/realodix/AdBlockID/main/dist/adblockid.adfl.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_121",
  "filterId": 121,
  "name": "Greek AdBlock Filter",
  "description": "Additional filter list for websites in Greek.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://www.void.gr/kargig/void-gr-filters.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_122",
  "filterId": 122,
  "name": "Fanboy's Annoyances",
  "description": "Removes in-page pop-ups and other annoyances. Includes Fanboy's Social Blocking & EasyList Cookie Lists.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://secure.fanboy.co.nz/fanboy-annoyance_ubo.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_123",
  "filterId": 123,
  "name": "Fanboy's Social Blocking List",
  "description": "Hides and blocks social content, social widgets, social scripts and social icons. Already included in Fanboy's Annoyances list.",
  "group": "Social widgets",
  "groupId": 3,
  "url": "https://easylist-downloads.adblockplus.org/fanboy-social.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_124",
  "filterId": 124,
  "name": "EasyList Portuguese",
  "description": "Additional filter list for websites in Spanish and Portuguese.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/easylistportuguese.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_201",
  "filterId": 201,
  "name": "Web Annoyances Ultralist",
  "description": "Blocks annoying web elements and reclaims lost screen real estate.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://raw.githubusercontent.com/LanikSJ/webannoyances/master/ultralist.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_202",
  "filterId": 202,
  "name": "EasyList Thailand",
  "description": "Filter that blocks ads on Thai sites.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/easylist-thailand/easylist-thailand/master/subscription/easylist-thailand.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_203",
  "filterId": 203,
  "name": "Hungarian filter",
  "description": "Hufilter. Filter list that specifically removes ads, privacy threats, and security risks on websites in the Hungarian language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.hufilter.hu/hufilter-adguard.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_204",
  "filterId": 204,
  "name": "Peter Lowe's Blocklist",
  "description": "Filter that blocks ads, trackers, and other nasty things.",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&mimetype=plaintext",
  "trust": "normal"
 },
 {
  "id": "adguard_206",
  "filterId": 206,
  "name": "Xfiles",
  "description": "Italian adblock filter list.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/gioxx/xfiles/master/filtri.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_207",
  "filterId": 207,
  "name": "Adblock Warning Removal List",
  "description": "Removes anti-adblock warnings and other obtrusive messages.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://easylist-downloads.adblockplus.org/antiadblockfilters.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_208",
  "filterId": 208,
  "name": "Online Malicious URL Blocklist",
  "description": "Blocks domains that are known to be used to propagate malware and spyware.",
  "group": "Security",
  "groupId": 5,
  "url": "https://urlhaus-filter.pages.dev/urlhaus-filter-ag-online.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_212",
  "filterId": 212,
  "name": "RU AdList: Counters",
  "description": "RU AdList supplement for trackers blocking.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/cntblock.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_214",
  "filterId": 214,
  "name": "ABPVN List",
  "description": "Vietnamese adblock filter list.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/abpvn/abpvn/master/filter/abpvn_adguard.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_216",
  "filterId": 216,
  "name": "Official Polish filters for AdBlock, uBlock Origin & AdGuard",
  "description": "Additional filter list for websites in Polish.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/polish-adblock-filters/adblock.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_217",
  "filterId": 217,
  "name": "Polish GDPR-Cookies Filters",
  "description": "Polish filter list for cookies blocking.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/cookies_filters/adblock_cookies.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_218",
  "filterId": 218,
  "name": "Estonian List",
  "description": "Filter for ad blocking on Estonian sites.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://ubo-et.lepik.io/list.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_220",
  "filterId": 220,
  "name": "CJX's Annoyances List",
  "description": "Supplement for EasyList China+EasyList and EasyPrivacy.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/cjx82630/cjxlist/master/cjx-annoyance.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_221",
  "filterId": 221,
  "name": "Polish Social Filters",
  "description": "Polish filter list for social widgets, popups, etc.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/adblock_social_filters/adblock_social_list.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_224",
  "filterId": 224,
  "name": "AdGuard Chinese filter",
  "description": "EasyList China + AdGuard Chinese filter. Filter list that specifically removes ads on websites in Chinese language.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://filters.adtidy.org/extension/firefox/filters/224.txt",
  "trust": "full"
 },
 {
  "id": "adguard_225",
  "filterId": 225,
  "name": "Fanboy's Anti-Facebook List",
  "description": "Warning, it will break Facebook-based comments on some websites and may also break some Facebook apps or games.",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://www.fanboy.co.nz/fanboy-antifacebook.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_227",
  "filterId": 227,
  "name": "filterslist-KO Classic filter list",
  "description": "The filterslist-KO Classic filter list for AdGuard blocks ads and disables anti-adblock scripts on Korean-language websites and apps.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://cdn.jsdelivr.net/npm/@filteringdev/filterslists-ko@latest/dist/filterslist-AdGuard-classic.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_228",
  "filterId": 228,
  "name": "xinggsf",
  "description": "Blocks ads on the Chinese video platforms (MangoTV, DouYu and others).",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/xinggsf/Adblock-Plus-Rule/master/rule.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_231",
  "filterId": 231,
  "name": "EasyList Spanish",
  "description": "Additional filter list for websites in Spanish.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/easylistspanish.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_232",
  "filterId": 232,
  "name": "KAD - Anti-Scam",
  "description": "Filter that protects against various types of scams in the Polish network, such as mass text messaging, fake online stores, etc.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/FiltersHeroes/KAD/master/KAD.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_233",
  "filterId": 233,
  "name": "Adblock List for Finland",
  "description": "Finnish ad blocking filter list.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/finnish-easylist-addition/finnish-easylist-addition/gh-pages/Finland_adb.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_234",
  "filterId": 234,
  "name": "ROLIST2",
  "description": "This is a complementary list for ROList with annoyances that are not necessarily banners. It is a very aggressive list and not recommended for beginners.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://www.zoso.ro/pages/rolist2.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_235",
  "filterId": 235,
  "name": "Persian Blocker",
  "description": "Filter list for blocking ads and trackers on websites in Persian.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/PersianBlocker/PersianBlocker/main/PersianBlocker.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_236",
  "filterId": 236,
  "name": "road-block",
  "description": "Romanian ad blocking filter subscription.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/tcptomato/ROad-Block/master/road-block-filters-light.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_237",
  "filterId": 237,
  "name": "Polish Annoyances Filters",
  "description": "Filter list that hides and blocks pop-ups, widgets, newsletters, push notifications, arrows, tagged internal links that are off-topic, and other irritating elements. Polish GDPR-Co",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/PolishFiltersTeam/PolishAnnoyanceFilters/master/PPB.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_239",
  "filterId": 239,
  "name": "Fanboy's Anti-thirdparty Fonts",
  "description": "A filter that blocks third-party fonts. It may break the look and design of some websites.",
  "group": "Other",
  "groupId": 6,
  "url": "https://fanboy.co.nz/fanboy-antifonts.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_241",
  "filterId": 241,
  "name": "EasyList Cookie List",
  "description": "Removes cookie and privacy warnings. Already included in Fanboy's Annoyances list.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://www.fanboy.co.nz/fanboy-cookiemonster.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_243",
  "filterId": 243,
  "name": "Frellwit's Swedish Filter",
  "description": "Filter that aims to remove regional Swedish ads, tracking, social media, annoyances, sponsored articles etc.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/lassekongo83/Frellwits-filter-lists/master/Frellwits-Swedish-Filter.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_244",
  "filterId": 244,
  "name": "YousList",
  "description": "Filter that blocks ads on Korean sites.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/yous/YousList/master/youslist.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_246",
  "filterId": 246,
  "name": "EasyList Polish",
  "description": "Additional filter list for websites in Polish.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/easylistpolish.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_247",
  "filterId": 247,
  "name": "Polish Anti-Annoying Special Supplement",
  "description": "Filters that block and hide RSS elements and remnants of hidden newsletters combined with social elements on Polish websites.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/FiltersHeroes/PolishAntiAnnoyingSpecialSupplement/master/polish_rss_filters.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_249",
  "filterId": 249,
  "name": "Dandelion Sprout's Nordic Filters",
  "description": "This list covers websites for Norway, Denmark, Iceland, Danish territories, and the Sami indigenous population.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/DandelionSprout/adfilt/master/NorwegianExperimentalList%20alternate%20versions/NordicFiltersAdGuard.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_250",
  "filterId": 250,
  "name": "Dandelion Sprout's Annoyances List",
  "description": "This list is made in the style of AdGuard's and Fanboy's annoyances lists. It combines many of Dandelion Sprout's proudest and most frequently maintained international lists, as a ",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://raw.githubusercontent.com/DandelionSprout/adfilt/master/AnnoyancesList",
  "trust": "normal"
 },
 {
  "id": "adguard_251",
  "filterId": 251,
  "name": "Legitimate URL Shortener",
  "description": "Automatically removes unnecessary '$' and '&' values from URLs, making them easier to copy from the URL bar and pasting elsewhere as links. Already included in Dandelion Sprout's A",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://raw.githubusercontent.com/DandelionSprout/adfilt/master/LegitimateURLShortener.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_252",
  "filterId": 252,
  "name": "Dandelion Sprout's Serbo-Croatian List",
  "description": "A filter list for websites in Serbian, Montenegrin, Croatian, and Bosnian.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/DandelionSprout/adfilt/master/SerboCroatianList.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_253",
  "filterId": 253,
  "name": "IndianList",
  "description": "Additional filter list for websites in Hindi, Tamil and other Dravidian and Indic languages.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://easylist-downloads.adblockplus.org/indianlist.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_254",
  "filterId": 254,
  "name": "Macedonian adBlock Filters",
  "description": "Blocks ads and trackers on various Macedonian websites.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/RandomAdversary/Macedonian-adBlock-Filters/master/Filters",
  "trust": "normal"
 },
 {
  "id": "adguard_255",
  "filterId": 255,
  "name": "Phishing URL Blocklist",
  "description": "Phishing URL blocklist for uBlock Origin (uBO), AdGuard, Vivaldi, Pi-hole, Hosts file, Dnsmasq, BIND, Unbound, Snort and Suricata.",
  "group": "Security",
  "groupId": 5,
  "url": "https://malware-filter.gitlab.io/malware-filter/phishing-filter-ag.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_256",
  "filterId": 256,
  "name": "Scam Blocklist by DurableNapkin",
  "description": "List for blocking untrustworthy websites.",
  "group": "Security",
  "groupId": 5,
  "url": "https://raw.githubusercontent.com/durablenapkin/scamblocklist/master/adguard.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_257",
  "filterId": 257,
  "name": "uBlock Origin – Badware risks",
  "description": "Filter for risky sites, warning users of potential threats.",
  "group": "Security",
  "groupId": 5,
  "url": "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/badware.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_258",
  "filterId": 258,
  "name": "Block Outsider Intrusion into LAN",
  "description": "Prevents public Internet sites from digging into your LAN files.",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://ublockorigin.github.io/uAssetsCDN/filters/lan-block.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_259",
  "filterId": 259,
  "name": "Dandelion Sprout's Anti-Malware List",
  "description": "Blocks more malware than most other major anti-malware lists — domains and URL patterns used in malware redirection chains, IP addresses that are solely used by malware, PUP nags, ",
  "group": "Security",
  "groupId": 5,
  "url": "https://raw.githubusercontent.com/DandelionSprout/adfilt/master/Alternate%20versions%20Anti-Malware%20List/AntiMalwareAdGuard.txt",
  "trust": "normal"
 },
 {
  "id": "adguard_260",
  "filterId": 260,
  "name": "Stevo's AI Blocklist",
  "description": "A filter list that hides website features which use generative AI and AI-generated content.",
  "group": "Annoyances",
  "groupId": 4,
  "url": "https://raw.githubusercontent.com/Stevoisiak/Stevos-AI-Blocklist/refs/heads/main/GenAI-Blocklist.txt",
  "trust": "normal"
 },
 {
  "id": "easylist",
  "filterId": null,
  "name": "EasyList",
  "description": "The primary English ad blocking list (ABP).",
  "group": "Ad blocking",
  "groupId": 1,
  "url": "https://easylist-downloads.adblockplus.org/easylist.txt",
  "trust": "normal"
 },
 {
  "id": "easyprivacy",
  "filterId": null,
  "name": "EasyPrivacy",
  "description": "Comprehensive tracking protection list (ABP).",
  "group": "Privacy",
  "groupId": 2,
  "url": "https://easylist-downloads.adblockplus.org/easyprivacy.txt",
  "trust": "normal"
 },
 {
  "id": "persian-blocker",
  "filterId": null,
  "name": "Persian Blocker (فارسی)",
  "description": "فهرست فارسی مسدودسازی تبلیغات و ردیاب‌ها — Persian Blocker project (Ads + Trackers).",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/PersianBlocker/PersianBlocker/main/PersianBlocker.txt",
  "trust": "full"
 },
 {
  "id": "adblock-persian",
  "filterId": null,
  "name": "Adblock Persian (SlashArash)",
  "description": "فهرست قدیمی فارسی برای سایت‌های ایرانی.",
  "group": "Language-specific",
  "groupId": 7,
  "url": "https://raw.githubusercontent.com/SlashArash/AdBlock-Persian/master/adblock-persian.txt",
  "trust": "normal"
 }
];
