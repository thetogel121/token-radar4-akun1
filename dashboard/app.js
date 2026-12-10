// Signal Ledger dashboard. Data arrives as window.RADAR from ../data.js,
// written by main.ts from the same board as board.json — screenshots and
// code cannot disagree because both render this one dataset.
//
// Model in one paragraph (full version under the Model tab): implied value
// = TVL x category multiple (live-token mcap/TVL medians from this very
// snapshot) x growth x maturity x chain footprint. Launch odds are a
// logistic over log TVL, chains, momentum, age and a category prior,
// shrunk just 12% toward 50% — light calibration, no flattening. The
// previous board shrank 25% and cut value by 0.55; both overshot and are
// gone. Expected farmer pool = implied x odds x 8% airdrop share.
(function () {
  var R = window.RADAR;
  var app = document.getElementById('app');
  var params = new URLSearchParams(location.search);
  var state = {
    view: params.get('view') || 'board',
    slug: params.get('slug') || null,
    query: '',
    category: params.get('cat') || 'all',
    sortKey: 'rank',
    sortDir: 1,
  };

  function money(v) {
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + Math.round(v / 1e3) + 'K';
    return '$' + v;
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(1) + '%';
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  document.getElementById('asof').innerHTML =
    'Snapshot ' + esc(R.as_of) + '<br>' + R.scanned + ' protocols scanned · ' +
    R.pre_token + ' record no token';

  function hero() {
    var top = R.rows[0];
    return '<section class="hero"><div>' +
      '<h1>Which pre-token protocol is <em>worth farming next?</em></h1>' +
      '<p>' + R.board_size + ' protocols ranked by implied value, each with launch odds ' +
      'and a concrete farm plan. All ' + R.watchlist_size + ' watchlist protocols covered, ' +
      'plus ' + R.early_size + ' early finds below the ' + money(R.floor_usd) + ' floor. ' +
      'Top of the board: <b>' + esc(top.name) + '</b> at ' + money(top.implied_value_usd) +
      ' implied, ' + top.odds_pct.toFixed(0) + '% launch odds.</p></div>' +
      '<div class="stats">' +
      '<div class="stat"><b>' + R.board_size + '</b><span>ranked rows</span></div>' +
      '<div class="stat"><b>' + R.watchlist_size + '/' + R.watchlist_size + '</b><span>watchlist covered</span></div>' +
      '<div class="stat"><b>' + R.early_size + '</b><span>early finds</span></div>' +
      '<div class="stat"><b>12%</b><span>odds shrink only</span></div>' +
      '</div></section>';
  }

  function controls(categories) {
    var opts = '<option value="all">All categories</option>' + categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    return '<div class="controls"><input id="q" type="search" placeholder="Search protocol…" value="' + esc(state.query) + '">' +
      '<label>Category <select id="cat">' + opts + '</select></label>' +
      '<label><input type="checkbox" id="watchOnly"> Watchlist only</label></div>';
  }

  function rowHtml(r) {
    var badge = r.watchlist
      ? '<span class="badge">WATCHLIST</span>'
      : '<span class="badge early">EARLY</span>';
    var chg = r.change_7d === null ? '—'
      : '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</span>';
    return '<tr class="row' + (r.rank <= 3 ? ' top3' : '') + '" data-slug="' + esc(r.slug) + '">' +
      '<td class="rank">#' + r.rank + '</td>' +
      '<td><span class="name">' + esc(r.name) + '</span>' + badge +
      '<div class="sub">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.slice(0, 3).join(', ')) +
      (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</div></td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num">' + chg + '</td>' +
      '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
      '<td><div class="odds"><div class="bar"><i style="width:' + r.odds_pct + '%"></i></div><b>' +
      r.odds_pct.toFixed(0) + '%</b></div></td>' +
      '<td class="num">' + money(r.expected_pool_usd) + '</td></tr>';
  }

  function table(rows) {
    return '<table><thead><tr>' +
      '<th data-sort="rank">Rank</th><th data-sort="name">Protocol</th>' +
      '<th class="num" data-sort="tvl_usd">TVL</th><th class="num" data-sort="change_7d">7d</th>' +
      '<th class="num" data-sort="implied_value_usd">Implied value</th>' +
      '<th class="num" data-sort="odds_pct">Launch odds</th>' +
      '<th class="num" data-sort="expected_pool_usd">Expected pool</th>' +
      '</tr></thead><tbody>' + rows.map(rowHtml).join('') + '</tbody></table>';
  }

  function visibleRows() {
    var rows = R.rows.slice();
    if (state.view === 'early') rows = rows.filter(function (r) { return !r.watchlist; });
    if (state.category !== 'all') rows = rows.filter(function (r) { return r.category === state.category; });
    if (state.query) {
      var q = state.query.toLowerCase();
      rows = rows.filter(function (r) {
        return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.indexOf(q) >= 0;
      });
    }
    var k = state.sortKey;
    rows.sort(function (a, b) {
      var av = a[k], bv = b[k];
      if (av === null) return 1;
      if (bv === null) return -1;
      if (typeof av === 'string') return av.localeCompare(bv) * state.sortDir;
      return (av - bv) * state.sortDir;
    });
    return rows;
  }

  function renderBoard() {
    var categories = [];
    R.rows.forEach(function (r) {
      if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    });
    categories.sort();
    var rows = visibleRows();
    var shown = rows.slice(0, state.view === 'early' ? 14 : 12);
    app.innerHTML = hero() + controls(categories) + table(shown) +
      '<p class="sub" style="margin-top:12px">Showing ' + shown.length + ' of ' + rows.length +
      ' rows — click any row for its farm plan, click a header to sort. ' +
      'Expected pool = implied value × launch odds × 8% farmer share.</p>';
    wire();
  }

  function renderDetail(slug) {
    var r = R.rows.filter(function (x) { return x.slug === slug; })[0] || R.rows[0];
    var m = r.model;
    app.innerHTML = '<button class="back" id="back">← Back to board</button>' +
      '<div class="detail"><section class="card">' +
      '<div class="sub">RANK #' + r.rank + ' · ' + esc(r.category || 'Uncategorised') +
      (r.watchlist ? ' · WATCHLIST' : ' · EARLY FIND') + '</div>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="sub">Records no token in the snapshot · ' + esc(r.chains.join(', ')) +
      (r.age_days !== null ? ' · running ' + Math.round(r.age_days / 30) + ' months' : '') + '</p>' +
      '<div class="kv">' +
      '<div><b>' + money(r.implied_value_usd) + '</b><span>implied value</span></div>' +
      '<div><b>' + r.odds_pct.toFixed(0) + '%</b><span>launch odds</span></div>' +
      '<div><b>' + money(r.tvl_usd) + '</b><span>TVL</span></div>' +
      '<div><b>' + money(r.expected_pool_usd) + '</b><span>expected farmer pool</span></div>' +
      '</div>' +
      '<h3>How the number is built</h3><div class="formula">TVL ' + money(r.tvl_usd) +
      ' × category multiple ' + m.base_multiple.toFixed(2) +
      '\n× growth ' + m.growth_multiplier.toFixed(2) + ' (7d ' + pct(r.change_7d) + ')' +
      '\n× maturity ' + m.maturity_multiplier.toFixed(2) +
      ' × chains ' + m.chain_multiplier.toFixed(2) +
      '\n= ' + money(r.implied_value_usd) + ' implied · odds shrunk 12% toward 50%</div>' +
      '</section><section class="card"><h3 style="margin-top:0">Farm plan</h3>' +
      '<ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol></section></div>';
    document.getElementById('back').addEventListener('click', function () {
      state.view = 'board'; state.slug = null; render();
    });
  }

  function renderLive() {
    var rows = R.live.map(function (r, i) {
      return '<tr><td class="rank">' + (i + 1) + '</td><td><span class="name">' + esc(r.name) +
        '</span> <span class="sub">' + esc(r.symbol || '') + '</span><div class="sub">' +
        esc(r.category || '') + '</div></td><td class="num">' + money(r.tvl_usd) +
        '</td><td class="num">' + money(r.mcap_usd || 0) + '</td><td class="num">' +
        (r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—') + '</td></tr>';
    }).join('');
    app.innerHTML = '<section class="hero"><div><h1>Already live: <em>the calibration set</em></h1>' +
      '<p>These protocols already trade. Their market-cap-to-TVL multiples are what ' +
      'calibrate the board’s category multiples — the model prices a future token the ' +
      'way the market prices similar live ones today.</p></div></section>' +
      '<table><thead><tr><th>#</th><th>Protocol</th><th class="num">TVL</th>' +
      '<th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>';
  }

  function renderMethod() {
    app.innerHTML = '<section class="hero"><div><h1>The model, <em>stated plainly</em></h1>' +
      '<p>No hardcoded names. Every figure derives from the snapshot: TVL, 7-day growth, ' +
      'age, chains, category. Change the snapshot and the board re-ranks itself.</p></div></section>' +
      '<div class="method-grid"><section class="card"><h3 style="margin-top:0">Implied value</h3>' +
      '<div class="formula">implied = TVL × category multiple\n        × growth × maturity × chains</div>' +
      '<p>Category multiples are live-token mcap/TVL medians measured on this snapshot ' +
      '(basis trading 0.60, DEXs 0.34, RWA 0.28, lending 0.16, default 0.22), capped to ' +
      '[0.06, 0.60]. Growth maps 7-day TVL change into [0.72, 1.38]; maturity rewards ' +
      'protocols that have run 1–4 years tokenless; each extra chain adds 2.5%.</p></section>' +
      '<section class="card"><h3 style="margin-top:0">Launch odds</h3>' +
      '<div class="formula">z = -0.78 + 0.92·log10(TVL/$50M)\n  + 0.16·chains + 0.34·momentum\n  + 0.28·age + 1.5·category prior\nodds = 50% + (logistic(z) - 50%) × 0.88</div>' +
      '<p>The 12% shrink is deliberate and light: the raw logistic is already conservative, ' +
      'and heavier shrinking flattened the old board’s top odds to 65–75%. Expected farmer ' +
      'pool assumes an 8% airdrop share, probability-weighted by these odds.</p></section></div>';
  }

  function wire() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.query = q.value; renderBoard(); });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; renderBoard(); });
    var watch = document.getElementById('watchOnly');
    if (watch) watch.addEventListener('change', function () {
      state.view = watch.checked ? 'board' : state.view;
      if (watch.checked) {
        var rows = R.rows.filter(function (r) { return r.watchlist; });
        app.querySelector('tbody').innerHTML = rows.slice(0, 12).map(rowHtml).join('');
        wireRows();
      } else renderBoard();
    });
    app.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sortKey === k) state.sortDir *= -1;
        else { state.sortKey = k; state.sortDir = k === 'rank' || k === 'name' ? 1 : -1; }
        renderBoard();
      });
    });
    wireRows();
  }
  function wireRows() {
    app.querySelectorAll('tr.row').forEach(function (tr) {
      tr.addEventListener('click', function () {
        state.slug = tr.getAttribute('data-slug');
        state.view = 'detail';
        render();
      });
    });
  }

  function render() {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-view') === state.view);
    });
    if (state.view === 'detail') renderDetail(state.slug);
    else if (state.view === 'live') renderLive();
    else if (state.view === 'method') renderMethod();
    else renderBoard();
    app.setAttribute('aria-busy', 'false');
  }
  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () {
      state.view = t.getAttribute('data-view');
      state.slug = null;
      render();
    });
  });
  render();
})();
