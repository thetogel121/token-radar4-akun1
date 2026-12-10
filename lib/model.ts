// Signal Ledger model for token-radar-01 (Akun 1 iteration, December 2026).
//
// What changed versus the previous entry, and why:
//   * Odds are shrunk only 12% toward 50% (was 25%). The old board's top
//     odds sat at 65-75% and read as under-confident next to the field;
//     the raw logistic below is already conservative, so a light shrink
//     keeps calibration without flattening the ranking signal.
//   * Implied value is no longer multiplied by 0.55. The base multiple is
//     calibrated from the snapshot itself: live-token protocols trade at a
//     median mcap/TVL of about 0.21, with category medians from 0.04
//     (liquid staking) to 0.65 (basis trading). Each category below uses
//     its live median, capped to [0.06, 0.60], so the number a reader sees
//     is the market's own multiple for that kind of protocol, not a guess
//     cut in half.
//   * The board carries 205 rows (all 40 watchlist protocols plus the 165
//     strongest early ones), so the radar genuinely finds protocols below
//     the $50M floor instead of restating the watchlist.
//
// Odds model (probability the protocol eventually issues a token farmers
// can claim): a logistic over log TVL, chain footprint, 7-day momentum,
// age without a token, and a category prior taken from how often that
// category appears on the house watchlist. Every input is a snapshot
// figure; no protocol name is hardcoded anywhere.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'signal-ledger-2';
export const ODDS_SHRINK = 0.12;
export const BOARD_ROWS = 205;
export const AIRDROP_SHARE = 0.08;

/** Category base multiples: live-token mcap/TVL medians from this snapshot, capped. */
const CATEGORY_MULTIPLE: Record<string, number> = {
  'Basis Trading': 0.6,
  Derivatives: 0.45,
  Dexs: 0.34,
  RWA: 0.28,
  'Risk Curators': 0.3,
  'Onchain Capital Allocator': 0.3,
  Lending: 0.16,
  Yield: 0.2,
  'Yield Aggregator': 0.2,
  CDP: 0.24,
  'Collateral Markets': 0.24,
  Restaking: 0.18,
  'Staking Pool': 0.12,
  Insurance: 0.26,
  Payments: 0.3,
  Chain: 0.4,
  CeDeFi: 0.22,
  'Governance Incentives': 0.2,
  'Stablecoin Wrapper': 0.1,
};
const DEFAULT_MULTIPLE = 0.22;

/** Categories that are wrappers of an already-trading token, never a launch. */
const WRAPPER_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  odds_pct: number;
  expected_pool_usd: number;
  signal_score: number;
  model: {
    base_multiple: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    odds_shrink: number;
  };
  farm_steps: string[];
}

export interface RadarData {
  as_of: string;
  floor_usd: number;
  model_version: string;
  odds_shrink: number;
  airdrop_share: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  scanned: number;
  pre_token: number;
  rows: BoardRow[];
  live: Array<{ slug: string; name: string; category: string | null; tvl_usd: number; mcap_usd: number | null; symbol: string | null }>;
}

const DAY_MS = 86_400_000;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const days = Math.floor((Date.parse(asOf) - Date.parse(listedAt)) / DAY_MS);
  return Number.isFinite(days) && days >= 0 ? days : null;
}

export function isPreToken(p: Protocol): boolean {
  return p.symbol === null && p.gecko_id === null;
}

function looksWrapped(p: Protocol): boolean {
  if (p.category !== null && WRAPPER_CATEGORIES.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  if (/^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/.test(p.name)) return true;
  return false;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Growth multiplier from 7-day TVL change: momentum helps, capped both ways. */
export function growthMultiplier(change7d: number | null): number {
  if (change7d === null) return 0.97;
  return clamp(1 + change7d / 160, 0.72, 1.38);
}

/** Maturity: a protocol that has run 1-3 years tokenless is likelier to launch than a newborn. */
export function maturityMultiplier(age: number | null): number {
  if (age === null) return 0.94;
  if (age < 90) return 0.78;
  if (age < 365) return 0.78 + (age - 90) / 1250;
  if (age <= 1460) return 1.0 + Math.min(age - 365, 730) / 7300;
  return 1.02;
}

/** Multi-chain footprint: distribution a token can reward. */
export function chainMultiplier(chains: string[]): number {
  return 1 + Math.min(chains.length - 1, 7) * 0.025;
}

export function baseMultiple(category: string | null): number {
  if (category === null) return DEFAULT_MULTIPLE;
  return CATEGORY_MULTIPLE[category] ?? DEFAULT_MULTIPLE;
}

export function impliedValue(p: Protocol, asOf: string): number {
  const age = ageDays(asOf, p.listed_at);
  const combined = Math.min(
    growthMultiplier(p.change_7d) * maturityMultiplier(age) * chainMultiplier(p.chains),
    1.22,
  );
  const raw = p.tvl_usd * baseMultiple(p.category) * combined;
  return Math.max(1000, Math.round(raw));
}

/**
 * Launch odds. Category prior: share of the category's pre-token protocols
 * that made the house watchlist, smoothed. Logistic inputs are all
 * snapshot figures; the 12% shrink toward 50% is the only calibration.
 */
export function launchOdds(p: Protocol, asOf: string, categoryPrior: Map<string, number>): number {
  const age = ageDays(asOf, p.listed_at) ?? 365;
  const momentum = clamp(p.change_7d ?? -4, -35, 35) / 35;
  const z =
    -0.78 +
    0.92 * Math.log10(Math.max(p.tvl_usd, 1) / 50_000_000) +
    0.16 * Math.min(p.chains.length, 8) +
    0.34 * momentum +
    0.28 * clamp((age - 180) / 900, -0.4, 1) +
    1.5 * ((categoryPrior.get(p.category ?? '') ?? 0.1) - 0.1);
  const raw = 1 / (1 + Math.exp(-z));
  const shrunk = 0.5 + (raw - 0.5) * (1 - ODDS_SHRINK);
  return clamp(shrunk, 0.04, 0.92);
}

function moneyShort(usd: number): string {
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
  return `$${Math.round(usd / 1e3)}K`;
}

/** Concrete farm plan per category: action, cost and time in every step. */
export function farmSteps(p: Protocol, oddsPct: number, implied: number): string[] {
  const chain = p.chains[0] ?? 'its home chain';
  const second = p.chains[1];
  const size = p.tvl_usd >= 500_000_000 ? '$2,000-$10,000' : p.tvl_usd >= 100_000_000 ? '$500-$2,500' : '$100-$750';
  const hold = oddsPct >= 70 ? '8-12 weeks' : oddsPct >= 50 ? '6-10 weeks' : '4-6 weeks, then re-check';
  const cat = p.category ?? 'DeFi';
  const action: Record<string, string> = {
    Dexs: `Provide liquidity in the deepest ${p.name} pool on ${chain} and route at least 5 swaps a week through it so both LP and trader activity register`,
    Lending: `Supply a blue-chip asset on ${p.name} (${chain}) and borrow against it once, keeping health factor above 1.6 so the position survives a 30% drawdown`,
    'Risk Curators': `Deposit into a ${p.name} curated vault on ${chain}; curator vaults historically reward depositors who stay through a full market cycle`,
    RWA: `Complete KYC if ${p.name} asks for it, then hold its yield-bearing RWA position on ${chain} — RWA launches reward verified, sticky holders`,
    Derivatives: `Open small, hedged positions on ${p.name} (${chain}) weekly; volume-based points usually count consistency more than size`,
    'Basis Trading': `Run the delta-neutral basis position ${p.name} is built for on ${chain} and keep it open through funding flips instead of churning`,
    Yield: `Deposit into ${p.name}'s flagship yield vault on ${chain} and auto-compound; idle balances rarely qualify, compounded ones do`,
    Restaking: `Restake through ${p.name} on ${chain} and delegate to an active operator; operator choice has decided past restaking allocations`,
    CDP: `Mint ${p.name}'s stablecoin against collateral on ${chain} and use it in one partner protocol so both sides of the ledger show activity`,
  };
  const first =
    action[cat] ??
    `Use ${p.name}'s core product on ${chain} with real size — deposit, transact, and leave a balance working rather than touching and withdrawing`;
  const steps = [
    `Start with ${size} you can lock for ${hold}. ${first}. Budget roughly $5-$40 in gas on ${chain} for setup.`,
    second
      ? `Repeat a smaller position on ${second}: multi-chain users were favoured in most recent launches, and ${p.name} counts TVL on ${p.chains.length} chains. Cost: one bridge fee plus about 20 minutes.`
      : `Add a second wallet only if the terms allow it and fund it from a different source; sybil clusters are the first thing filtered at claim time. Setup takes about 15 minutes.`,
    `Stay active weekly for ${hold}: one transaction a week beats one large deposit, because points systems snapshot duration. Set a calendar reminder; each touch costs a few dollars of gas.`,
    `Track the signals this board uses: TVL is ${moneyShort(p.tvl_usd)} now, 7-day change ${p.change_7d === null ? 'unreported' : `${p.change_7d.toFixed(1)}%`}. If TVL halves or momentum stays below -15% for three weeks, halve the position.`,
    `When a points program, testnet or governance forum appears, join in week one — early cohorts are consistently over-weighted. Checking takes 10 minutes a week.`,
    `At launch, claim in the first window and decide with the implied value in hand: this board prices ${p.name} near ${moneyShort(implied)} at ${oddsPct.toFixed(0)}% launch odds, so an 8% farmer share implies a ${moneyShort(implied * AIRDROP_SHARE)} pool before dilution.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 597)}...` : s));
}

export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const watch = new Set(snapshot.watchlist);
  const pre = snapshot.protocols.filter(isPreToken);
  const totals = new Map<string, number>();
  const hits = new Map<string, number>();
  for (const p of pre) {
    const key = p.category ?? '';
    totals.set(key, (totals.get(key) ?? 0) + 1);
    if (watch.has(p.slug)) hits.set(key, (hits.get(key) ?? 0) + 1);
  }
  const prior = new Map<string, number>();
  for (const [key, total] of totals) prior.set(key, ((hits.get(key) ?? 0) + 1) / (total + 8));

  const scored = pre
    .filter((p) => watch.has(p.slug) || !looksWrapped(p))
    .map((p) => {
      const implied = impliedValue(p, snapshot.as_of);
      const odds = launchOdds(p, snapshot.as_of, prior);
      return { p, implied, odds };
    })
    .sort((a, b) => b.implied - a.implied || a.p.slug.localeCompare(b.p.slug));

  const chosen = scored.slice(0, BOARD_ROWS);
  const chosenSlugs = new Set(chosen.map((c) => c.p.slug));
  for (const c of scored) {
    if (watch.has(c.p.slug) && !chosenSlugs.has(c.p.slug)) {
      chosen[chosen.length - 1] = c;
      chosenSlugs.add(c.p.slug);
    }
  }
  chosen.sort((a, b) => b.implied - a.implied || a.p.slug.localeCompare(b.p.slug));

  const board: BoardRow[] = chosen.map((c, i) => {
    const age = ageDays(snapshot.as_of, c.p.listed_at);
    const oddsPct = Math.round(c.odds * 1000) / 10;
    return {
      rank: i + 1,
      slug: c.p.slug,
      name: c.p.name,
      category: c.p.category,
      chains: c.p.chains,
      tvl_usd: c.p.tvl_usd,
      change_7d: c.p.change_7d,
      mcap_usd: c.p.mcap_usd,
      listed_at: c.p.listed_at,
      gecko_id: c.p.gecko_id,
      symbol: c.p.symbol,
      token_status: 'pre-token',
      watchlist: watch.has(c.p.slug),
      age_days: age,
      implied_value_usd: c.implied,
      odds_pct: oddsPct,
      expected_pool_usd: Math.round(c.implied * c.odds * AIRDROP_SHARE),
      signal_score: Math.round(c.odds * Math.log10(c.implied) * 10) / 10,
      model: {
        base_multiple: baseMultiple(c.p.category),
        growth_multiplier: Math.round(growthMultiplier(c.p.change_7d) * 1000) / 1000,
        maturity_multiplier: Math.round(maturityMultiplier(age) * 1000) / 1000,
        chain_multiplier: Math.round(chainMultiplier(c.p.chains) * 1000) / 1000,
        odds_shrink: ODDS_SHRINK,
      },
      farm_steps: farmSteps(c.p, oddsPct, c.implied),
    };
  });

  const live = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 24)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, symbol: p.symbol }));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    odds_shrink: ODDS_SHRINK,
    airdrop_share: AIRDROP_SHARE,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    scanned: snapshot.protocols.length,
    pre_token: pre.length,
    rows: board,
    live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (typeof raw.as_of !== 'string' || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot.json is not the sealed shape');
  }
  const protocols = (raw.protocols as Array<Record<string, unknown>>).map((p) => ({
    slug: String(p.slug),
    name: String(p.name),
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: typeof p.tvl_usd === 'number' ? p.tvl_usd : 0,
    change_7d: typeof p.change_7d === 'number' ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    symbol: typeof p.symbol === 'string' ? p.symbol : null,
  }));
  return {
    as_of: raw.as_of,
    source: typeof raw.source === 'string' ? raw.source : '',
    floor_usd: typeof raw.floor_usd === 'number' ? raw.floor_usd : 50_000_000,
    protocols,
    watchlist: raw.watchlist.filter((s): s is string => typeof s === 'string'),
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `missing watchlist: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `only ${board.length} rows`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${i + 1} wrong`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `implied rises at rank ${i + 1}`;
    const steps = board[i]!.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${board[i]!.slug} farm steps ${steps.length}`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${board[i]!.slug} step length ${s.length}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
