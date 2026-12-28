import { hostLabel, hostOf } from "@/features/netlinks/link";
import type { Bookmark } from "@/lib/storage/schema";
import { BookmarkCategory } from "@/lib/storage/schema";

import type { IconName } from "./choices";
import { DEFAULT_ICON } from "./choices";

// Layered like Niagara Launcher's Anycons: a known site wins, then keyword classes, then the
// section, then the default. Tables rather than heuristics, so a wrong guess is one line to fix
const SITE_ICONS: Record<string, IconName> = {
  airbnb: "Map",
  aliexpress: "Shopping",
  amazon: "Shopping",
  anthropic: "Bot",
  arstechnica: "News",
  arxiv: "Brain",
  asana: "Work",
  bandcamp: "Music",
  bbc: "News",
  behance: "Design",
  binance: "Money",
  bitbucket: "Code",
  bitwarden: "Security",
  bluesky: "Chat",
  booking: "Map",
  canva: "Design",
  claude: "Bot",
  cloudflare: "Shield",
  codepen: "Code",
  codesandbox: "Code",
  coinbase: "Money",
  coursera: "Brain",
  deezer: "Music",
  deliveroo: "Food",
  discord: "Chat",
  disneyplus: "Popcorn",
  doordash: "Food",
  dribbble: "Design",
  duolingo: "Brain",
  ebay: "Shopping",
  epicgames: "Gaming",
  etsy: "Shopping",
  expedia: "Map",
  facebook: "Chat",
  fastmail: "Mail",
  figma: "Design",
  fitbit: "Heart",
  github: "Code",
  gitlab: "Code",
  gmail: "Mail",
  gog: "Gaming",
  grubhub: "Food",
  huggingface: "Bot",
  hulu: "Popcorn",
  instagram: "Camera",
  itch: "Gaming",
  jira: "Work",
  kayak: "Map",
  khanacademy: "Brain",
  lastpass: "Security",
  linear: "Work",
  linkedin: "Work",
  mastodon: "Chat",
  midjourney: "Sparkles",
  monday: "Work",
  mullvad: "Shield",
  netflix: "Popcorn",
  nintendo: "Gaming",
  nordvpn: "Shield",
  notion: "Work",
  npmjs: "Code",
  nytimes: "News",
  obsidian: "Work",
  openai: "Bot",
  openstreetmap: "Map",
  paypal: "Money",
  perplexity: "Bot",
  pinterest: "Design",
  playstation: "Gaming",
  proton: "Mail",
  reddit: "Chat",
  reuters: "News",
  revolut: "Wallet",
  signal: "Chat",
  slack: "Chat",
  skyscanner: "Map",
  soundcloud: "Music",
  spotify: "Music",
  stackoverflow: "Code",
  steampowered: "Gaming",
  stripe: "Money",
  strava: "Heart",
  telegram: "Chat",
  theguardian: "News",
  theverge: "News",
  tidal: "Music",
  trello: "Work",
  tripadvisor: "Map",
  twitch: "Video",
  twitter: "Chat",
  udemy: "Brain",
  unsplash: "Camera",
  vercel: "Code",
  vimeo: "Video",
  whatsapp: "Chat",
  wikipedia: "Brain",
  wise: "Wallet",
  x: "Chat",
  xbox: "Gaming",
  ycombinator: "News",
  yelp: "Food",
  youtube: "Video",
  zoom: "Video"
};

// Most specific first, since the first match wins. Matched on word starts, so `developer` answers
// to `dev` while `rapid` never answers to `api`
const KEYWORD_ICONS: [IconName, string[]][] = [
  ["Bot", ["ai", "gpt", "llm", "chatbot", "copilot", "assistant", "neural", "prompt", "gemini"]],
  [
    "Code",
    [
      "code",
      "coding",
      "dev",
      "git",
      "api",
      "sdk",
      "docs",
      "npm",
      "repo",
      "compil",
      "debug",
      "deploy",
      "devops",
      "program",
      "engineer"
    ]
  ],
  ["Terminal", ["terminal", "shell", "cli", "bash", "linux", "ssh", "server", "console", "kernel"]],
  ["Security", ["password", "passkey", "vault", "auth", "login", "2fa", "otp", "credential"]],
  ["Shield", ["vpn", "privacy", "firewall", "antivirus", "malwarebytes", "proxy"]],
  ["Skull", ["hack", "exploit", "malware", "ctf", "pentest", "vuln", "breach"]],
  ["Mail", ["mail", "inbox", "smtp", "imap", "newsletter"]],
  ["Chat", ["chat", "social", "forum", "community", "message", "discuss", "thread"]],
  ["Popcorn", ["movie", "film", "cinema", "series", "episode", "netflix", "streaming"]],
  ["Video", ["video", "watch", "tube", "stream", "webinar", "meet", "conference"]],
  ["Podcast", ["podcast", "radio"]],
  ["Music", ["music", "audio", "song", "album", "playlist", "sound", "vinyl"]],
  ["Gaming", ["game", "gaming", "arcade", "esport", "speedrun", "console"]],
  ["News", ["news", "times", "press", "journal", "magazine", "gazette", "herald", "tribune", "blog"]],
  [
    "Brain",
    [
      "learn",
      "course",
      "study",
      "wiki",
      "edu",
      "research",
      "paper",
      "science",
      "univers",
      "academ",
      "tutorial",
      "lecture"
    ]
  ],
  ["Chart", ["analytic", "dashboard", "metric", "stat", "chart", "report", "insight", "telemetry"]],
  ["Money", ["bank", "pay", "finance", "invoice", "tax", "invest", "stock", "crypto", "billing"]],
  ["Wallet", ["wallet", "budget", "expense", "ledger"]],
  ["Shopping", ["shop", "store", "cart", "checkout", "market", "deal", "coupon", "price"]],
  ["Basket", ["grocer", "supermarket", "produce"]],
  ["Coffee", ["coffee", "cafe", "espresso", "roaster"]],
  ["Food", ["food", "recipe", "restaurant", "eat", "cook", "menu", "pizza", "kitchen", "delivery"]],
  [
    "Work",
    ["work", "office", "task", "project", "team", "calendar", "meeting", "ticket", "crm", "payroll", "recruit", "drive"]
  ],
  ["Design", ["design", "font", "typeface", "colour", "color", "palette", "icon", "illustrat", "portfolio", "brand"]],
  ["Camera", ["photo", "camera", "gallery", "lens", "shutter", "raw"]],
  ["CCTV", ["surveil", "cctv", "webcam", "doorbell"]],
  ["Map", ["map", "travel", "hotel", "flight", "trip", "route", "transit", "railway", "airline", "tour"]],
  ["Pin", ["location", "address", "postcode", "directory"]],
  ["Heart", ["health", "fitness", "gym", "workout", "medical", "doctor", "clinic", "yoga", "nutrition"]],
  ["Paw", ["pet", "dog", "cat", "animal", "vet", "wildlife"]],
  ["Home", ["home", "house", "estate", "rent", "apartment", "mortgage", "furniture", "garden"]],
  ["Launch", ["launch", "startup", "space", "rocket", "nasa", "orbit", "satellite"]],
  ["Zap", ["energy", "power", "electric", "battery", "solar", "grid"]],
  ["Phone", ["phone", "mobile", "carrier", "roaming", "sim"]],
  ["Web", ["web", "site", "internet", "browser", "portal", "hosting", "domain"]]
];

// A glyph left out has no opinion, so a link wearing it stays where its owner put it
const ICON_CATEGORIES: Partial<Record<IconName, BookmarkCategory>> = {
  Basket: BookmarkCategory.DAILY,
  Bot: BookmarkCategory.WORK,
  Brain: BookmarkCategory.WORK,
  Camera: BookmarkCategory.SOCIAL,
  Chart: BookmarkCategory.WORK,
  Chat: BookmarkCategory.SOCIAL,
  Code: BookmarkCategory.WORK,
  Coffee: BookmarkCategory.DAILY,
  Design: BookmarkCategory.WORK,
  Food: BookmarkCategory.DAILY,
  Gaming: BookmarkCategory.ENTERTAINMENT,
  Heart: BookmarkCategory.DAILY,
  Home: BookmarkCategory.DAILY,
  Mail: BookmarkCategory.DAILY,
  Money: BookmarkCategory.DAILY,
  Music: BookmarkCategory.ENTERTAINMENT,
  News: BookmarkCategory.DAILY,
  Podcast: BookmarkCategory.ENTERTAINMENT,
  Popcorn: BookmarkCategory.ENTERTAINMENT,
  Security: BookmarkCategory.DAILY,
  Skull: BookmarkCategory.WORK,
  Terminal: BookmarkCategory.WORK,
  Video: BookmarkCategory.ENTERTAINMENT,
  Wallet: BookmarkCategory.DAILY,
  Work: BookmarkCategory.WORK
};

const CATEGORY_ICONS: Record<string, IconName> = {
  [BookmarkCategory.DAILY]: "Star",
  [BookmarkCategory.ENTERTAINMENT]: "Popcorn",
  [BookmarkCategory.SOCIAL]: "Chat",
  [BookmarkCategory.WORK]: "Work"
};

type Link = Pick<Bookmark, "title" | "url">;

function iconFromLink({ url, title }: Link) {
  const site = SITE_ICONS[hostLabel(url)];
  if (site) {
    return site;
  }

  const words = `${hostOf(url)} ${title}`.toLowerCase().split(/[^a-z\d]+/);
  const match = KEYWORD_ICONS.find(([, keywords]) =>
    words.some(word => keywords.some(keyword => word.startsWith(keyword)))
  );

  return match?.[0];
}

export function pickIcon({ category, ...link }: Link & Pick<Bookmark, "category">) {
  return iconFromLink(link) ?? CATEGORY_ICONS[category.toLowerCase()] ?? DEFAULT_ICON;
}

export function pickCategory(link: Link) {
  const icon = iconFromLink(link);

  return icon && ICON_CATEGORIES[icon];
}
