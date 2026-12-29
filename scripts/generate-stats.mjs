#!/usr/bin/env node
/**
 * Generate self-hosted GitHub overview cards (SVG) for the profile README.
 *
 * No third-party card services (no Vercel deployment of github-readme-stats):
 * the numbers come straight from GitHub and are rendered to static SVG files
 * under assets/, which GitHub Actions refreshes on a schedule.
 *
 * Data sources:
 *   - REST: /users/:user, /users/:user/repos, each repo's languages_url
 *   - GraphQL contributionsCollection, with a public profile-page fallback
 *
 * Usage:
 *   GITHUB_TOKEN=... node scripts/generate-stats.mjs
 *   node scripts/generate-stats.mjs --user=jialanhu0915
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API_ROOT = 'https://api.github.com';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.resolve(SCRIPT_DIR, '..', 'assets');

const userArg = process.argv.find((arg) => arg.startsWith('--user='));
const USERNAME =
  userArg?.slice('--user='.length) ||
  process.env.GITHUB_REPOSITORY_OWNER ||
  'jialanhu0915';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

const CARD_WIDTH = 880;
const CARD_HEIGHT = 228;
const PAD_X = 28;
const BAR_WIDTH = CARD_WIDTH - PAD_X * 2;
const MONO_FONT = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";
const SANS_FONT =
  "'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', system-ui, -apple-system, sans-serif";

const OUTPUTS = [
  { locale: 'zh', theme: 'light', fileName: 'github-stats-zh-light.svg' },
  { locale: 'zh', theme: 'dark', fileName: 'github-stats-zh-dark.svg' },
  { locale: 'en', theme: 'light', fileName: 'github-stats-en-light.svg' },
  { locale: 'en', theme: 'dark', fileName: 'github-stats-en-dark.svg' },
];

const THEMES = {
  light: {
    bg0: '#FFFFFF',
    bg1: '#F4F8FC',
    border: '#DCE5EF',
    divider: '#E3EAF2',
    grid: '#94A3B8',
    dotOpacity: '0.28',
    track: '#EDF2F7',
    text: '#13202D',
    textSoft: '#4A5B6E',
    textMuted: '#68788B',
    accent0: '#2563EB',
    accent1: '#3B82F6',
    glow: '0.08',
    other: '#A9B7C8',
  },
  dark: {
    bg0: '#0D131C',
    bg1: '#131C28',
    border: '#263445',
    divider: '#223040',
    grid: '#94A3B8',
    dotOpacity: '0.16',
    track: '#1A2533',
    text: '#E9F0F8',
    textSoft: '#A0B0C3',
    textMuted: '#7E8FA3',
    accent0: '#3B82F6',
    accent1: '#60A5FA',
    glow: '0.14',
    other: '#55677C',
  },
};

const LOCALES = {
  zh: {
    title: 'GitHub 数据概览',
    repos: '公开仓库',
    stars: '获得星标',
    followers: '关注者',
    contributions: '年度贡献',
    languagesTitle: '常用语言',
    languagesNote: '按代码字节占比',
    other: '其他',
    noData: '暂无数据',
    ariaLabel: (login) => `${login} 的 GitHub 数据概览`,
  },
  en: {
    title: 'GITHUB OVERVIEW',
    repos: 'Public Repos',
    stars: 'Total Stars',
    followers: 'Followers',
    contributions: 'Contributions',
    languagesTitle: 'TOP LANGUAGES',
    languagesNote: 'by code bytes',
    other: 'Other',
    noData: 'No data yet',
    ariaLabel: (login) => `GitHub overview for ${login}`,
  },
};

const LANGUAGE_COLORS = {
  JavaScript: '#F1E05A',
  TypeScript: '#3178C6',
  Python: '#3572A5',
  HTML: '#E34C26',
  CSS: '#663399',
  Rust: '#DEA584',
  'C++': '#F34B7D',
  C: '#8B949E',
  Dart: '#00B4AB',
  Java: '#B07219',
  Lua: '#6E7FF3',
  Go: '#00ADD8',
  Shell: '#89E051',
  PowerShell: '#5391FE',
  Vue: '#41B883',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  Dockerfile: '#384D54',
  CMake: '#DA3434',
  Batchfile: '#C1F12E',
  'Jupyter Notebook': '#DA5B0B',
};
const FALLBACK_COLORS = ['#64748B', '#7C3AED', '#0EA5E9', '#14B8A6', '#F59E0B', '#EC4899'];

const API_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': `profile-stats-generator/${USERNAME}`,
  'X-GitHub-Api-Version': '2022-11-28',
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (char) => {
    switch (char) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      default:
        return '&quot;';
    }
  });
}

function formatNumber(value) {
  return new Intl.NumberFormat('en-US').format(value);
}

function truncateLabel(label, maxLength = 12) {
  return label.length > maxLength ? `${label.slice(0, maxLength - 1)}…` : label;
}

async function requestJson(url, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { ...API_HEADERS, ...(init.headers || {}) },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(
      `${init.method || 'GET'} ${url} -> ${response.status} ${response.statusText}${body ? `: ${body.slice(0, 200)}` : ''}`,
    );
  }
  return response.json();
}

async function fetchRepos() {
  const repos = [];
  for (let page = 1; ; page += 1) {
    const batch = await requestJson(
      `${API_ROOT}/users/${encodeURIComponent(USERNAME)}/repos?per_page=100&type=owner&page=${page}`,
    );
    repos.push(...batch);
    if (batch.length < 100) return repos;
  }
}

async function fetchContributionsFromGraphql() {
  const query = `
    query ($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
          }
        }
      }
    }
  `;
  const payload = await requestJson(`${API_ROOT}/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  });
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((error) => error.message).join('; '));
  }
  return payload.data?.user?.contributionsCollection?.contributionCalendar?.totalContributions ?? null;
}

async function fetchContributionsFromProfilePage() {
  const response = await fetch(`https://github.com/users/${encodeURIComponent(USERNAME)}/contributions`, {
    headers: { 'User-Agent': API_HEADERS['User-Agent'], Accept: 'text/html' },
  });
  if (!response.ok) {
    throw new Error(`GET contributions page -> ${response.status} ${response.statusText}`);
  }
  const html = await response.text();
  const match = html.match(/([\d,]+)\s*contributions?\s+in the last year/i);
  if (!match) throw new Error('Contribution total not found in the public contributions page');
  return Number(match[1].replace(/,/g, ''));
}

async function fetchContributions() {
  if (TOKEN) {
    try {
      return await fetchContributionsFromGraphql();
    } catch (error) {
      console.warn(`GraphQL contributions failed (${error.message}); trying public page instead.`);
    }
  }
  try {
    return await fetchContributionsFromProfilePage();
  } catch (error) {
    console.warn(`Could not read contribution total: ${error.message}`);
    return null;
  }
}

async function aggregateLanguages(repos) {
  const totals = new Map();
  const results = await Promise.all(
    repos.map(async (repo) => {
      try {
        return await requestJson(repo.languages_url);
      } catch (error) {
        console.warn(`Skipping languages for ${repo.name}: ${error.message}`);
        return null;
      }
    }),
  );

  for (const languages of results) {
    if (!languages) continue;
    for (const [language, bytes] of Object.entries(languages)) {
      if (!Number.isFinite(bytes) || bytes <= 0) continue;
      totals.set(language, (totals.get(language) || 0) + bytes);
    }
  }
  return totals;
}

async function collectStats() {
  const [user, allRepos, contributions] = await Promise.all([
    requestJson(`${API_ROOT}/users/${encodeURIComponent(USERNAME)}`),
    fetchRepos(),
    fetchContributions(),
  ]);

  const ownedRepos = allRepos.filter((repo) => !repo.fork && !repo.private);
  const stars = ownedRepos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0);
  const languageTotals = await aggregateLanguages(ownedRepos);

  return {
    login: user.login,
    publicRepos: user.public_repos,
    followers: user.followers,
    stars,
    contributions,
    languageTotals,
  };
}

function summarizeLanguages(languageTotals, otherLabel) {
  const sorted = [...languageTotals.entries()].sort((a, b) => b[1] - a[1]);
  const totalBytes = sorted.reduce((sum, [, bytes]) => sum + bytes, 0);
  if (totalBytes === 0) return [];

  const top = sorted.slice(0, 5).map(([name, bytes]) => ({ name, bytes, isOther: false }));
  const restBytes = sorted.slice(5).reduce((sum, [, bytes]) => sum + bytes, 0);
  const items = restBytes > 0 ? [...top, { name: otherLabel, bytes: restBytes, isOther: true }] : top;

  return items.map((item) => ({ ...item, pct: (item.bytes / totalBytes) * 100 }));
}

function languageFill(item, index, themeName) {
  if (item.isOther) return THEMES[themeName].other;
  return LANGUAGE_COLORS[item.name] || FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

function renderCard({ locale, themeName, stats }) {
  const theme = THEMES[themeName];
  const labels = LOCALES[locale];
  const isZh = locale === 'zh';
  const items = summarizeLanguages(stats.languageTotals, labels.other);
  const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0);

  const metrics = [
    { value: formatNumber(stats.publicRepos), label: labels.repos },
    { value: formatNumber(stats.stars), label: labels.stars },
    { value: formatNumber(stats.followers), label: labels.followers },
    { value: stats.contributions == null ? '—' : formatNumber(stats.contributions), label: labels.contributions },
  ];

  const columnWidth = BAR_WIDTH / 4;
  const metricMarkup = metrics
    .map((metric, index) => {
      const centerX = PAD_X + columnWidth * index + columnWidth / 2;
      return [
        `<text x="${centerX}" y="102" text-anchor="middle" font-size="29" font-weight="700" fill="${theme.text}" style="font-variant-numeric: tabular-nums">${escapeXml(metric.value)}</text>`,
        `<text x="${centerX}" y="123" text-anchor="middle" font-size="12" font-weight="500" fill="${theme.textSoft}" letter-spacing="${isZh ? '0.6' : '0.4'}">${escapeXml(metric.label)}</text>`,
      ].join('\n  ');
    })
    .join('\n  ');

  const separators = [1, 2, 3]
    .map((index) => {
      const x = PAD_X + columnWidth * index;
      return `<line x1="${x}" y1="78" x2="${x}" y2="126" stroke="${theme.divider}" stroke-width="1" stroke-opacity="0.8"/>`;
    })
    .join('\n  ');

  const barY = 181;
  const barHeight = 9;
  let cursorX = PAD_X;
  const segments = items
    .map((item, index) => {
      const rawWidth = totalBytes > 0 ? (item.bytes / totalBytes) * BAR_WIDTH : 0;
      const gap = index < items.length - 1 ? 2 : 0;
      const width = Math.max(rawWidth - gap, 1);
      const fill = languageFill(item, index, themeName);
      const markup = `<rect x="${cursorX.toFixed(2)}" y="${barY}" width="${width.toFixed(2)}" height="${barHeight}" fill="${fill}"/>`;
      cursorX += rawWidth;
      return markup;
    })
    .join('\n    ');

  const legend = items.length
    ? items
        .map((item, index) => {
          const slotWidth = BAR_WIDTH / items.length;
          const x = PAD_X + slotWidth * index;
          const fill = languageFill(item, index, themeName);
          const name = truncateLabel(item.name);
          return `<circle cx="${(x + 4).toFixed(2)}" cy="203" r="4" fill="${fill}"/>
  <text x="${(x + 14).toFixed(2)}" y="207.5" font-size="11.5"><tspan fill="${theme.textSoft}" font-weight="500">${escapeXml(name)}</tspan><tspan dx="6" fill="${theme.textMuted}" style="font-variant-numeric: tabular-nums">${item.pct.toFixed(1)}%</tspan></text>`;
        })
        .join('\n  ')
    : `<text x="${PAD_X}" y="207.5" font-size="11.5" fill="${theme.textMuted}">${escapeXml(labels.noData)}</text>`;

  const cardRadius = 18;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" role="img" aria-label="${escapeXml(labels.ariaLabel(stats.login))}" font-family="${SANS_FONT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${theme.bg0}"/>
      <stop offset="1" stop-color="${theme.bg1}"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${theme.accent0}"/>
      <stop offset="1" stop-color="${theme.accent1}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="0%" r="75%">
      <stop offset="0" stop-color="${theme.accent1}" stop-opacity="${theme.glow}"/>
      <stop offset="1" stop-color="${theme.accent1}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="${theme.grid}" fill-opacity="${theme.dotOpacity}"/>
    </pattern>
    <clipPath id="cardClip">
      <rect x="0.5" y="0.5" width="${CARD_WIDTH - 1}" height="${CARD_HEIGHT - 1}" rx="${cardRadius}"/>
    </clipPath>
    <clipPath id="barClip">
      <rect x="${PAD_X}" y="${barY}" width="${BAR_WIDTH}" height="${barHeight}" rx="${barHeight / 2}"/>
    </clipPath>
  </defs>

  <rect x="0.5" y="0.5" width="${CARD_WIDTH - 1}" height="${CARD_HEIGHT - 1}" rx="${cardRadius}" fill="url(#bg)" stroke="${theme.border}"/>
  <g clip-path="url(#cardClip)">
    <rect x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#dots)"/>
    <ellipse cx="100" cy="0" rx="320" ry="170" fill="url(#glow)"/>
  </g>

  <rect x="${PAD_X}" y="24" width="24" height="24" rx="7" fill="url(#accent)"/>
  <path d="M40 29.7 L41.65 33.74 L45.99 34.05 L42.66 36.87 L43.7 41.1 L40 38.8 L36.3 41.1 L37.34 36.87 L34.01 34.05 L38.35 33.74 Z" fill="#FFFFFF"/>
  <text x="62" y="41" font-size="${isZh ? '15' : '12.5'}" font-weight="700" fill="${theme.text}" letter-spacing="${isZh ? '0.4' : '1.4'}">${escapeXml(labels.title)}</text>
  <text x="${CARD_WIDTH - PAD_X}" y="40" text-anchor="end" font-family="${MONO_FONT}" font-size="11" fill="${theme.textMuted}">@${escapeXml(stats.login)}</text>
  <line x1="${PAD_X}" y1="60" x2="${CARD_WIDTH - PAD_X}" y2="60" stroke="${theme.divider}" stroke-width="1"/>

  ${metricMarkup}
  ${separators}

  <line x1="${PAD_X}" y1="146" x2="${CARD_WIDTH - PAD_X}" y2="146" stroke="${theme.divider}" stroke-width="1"/>

  <circle cx="${PAD_X + 3}" cy="166" r="3" fill="${theme.accent1}"/>
  <text x="${PAD_X + 12}" y="170" font-size="12" font-weight="600" fill="${theme.textSoft}" letter-spacing="${isZh ? '0.6' : '1.1'}">${escapeXml(labels.languagesTitle)}</text>
  <text x="${CARD_WIDTH - PAD_X}" y="170" text-anchor="end" font-size="11" fill="${theme.textMuted}">${escapeXml(labels.languagesNote)}</text>
  <rect x="${PAD_X}" y="${barY}" width="${BAR_WIDTH}" height="${barHeight}" rx="${barHeight / 2}" fill="${theme.track}"/>
  <g clip-path="url(#barClip)">
    ${segments}
  </g>
  ${legend}
</svg>`;
}

async function main() {
  console.log(`Collecting GitHub stats for ${USERNAME}...`);
  const stats = await collectStats();
  console.log(
    `repos=${stats.publicRepos} stars=${stats.stars} followers=${stats.followers} contributions=${stats.contributions ?? 'n/a'}`,
  );

  const totalBytes = [...stats.languageTotals.values()].reduce((sum, bytes) => sum + bytes, 0);
  const languageSummary = [...stats.languageTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, bytes]) => `${name} ${((bytes / totalBytes) * 100).toFixed(1)}%`)
    .join(', ');
  console.log(`languages: ${languageSummary || 'none'}`);

  await mkdir(OUTPUT_DIR, { recursive: true });
  for (const { locale, theme, fileName } of OUTPUTS) {
    const svg = renderCard({ locale, themeName: theme, stats });
    await writeFile(path.join(OUTPUT_DIR, fileName), `${svg}\n`, 'utf8');
    console.log(`wrote assets/${fileName}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
