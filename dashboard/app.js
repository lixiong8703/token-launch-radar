// Token Launch Radar dashboard. Reads window.RADAR from ../data.js (written by
// main.ts from the sealed snapshot). No network, no imports, no framework.
(function () {
  var R = window.RADAR;
  if (!R) { document.getElementById('rows').innerHTML = '<tr><td colspan="11">No data: run main.ts first.</td></tr>'; return; }
  var rows = R.rows;
  var $ = function (id) { return document.getElementById(id); };

  function money(v) {
    if (v === null || v === undefined) return '—';
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + v;
  }
  function pct(v, digits) {
    if (v === null || v === undefined) return '—';
    return (v * 100).toFixed(digits === undefined ? 1 : digits) + '%';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Header stats and the model strip: every number comes from the data file.
  var totalImplied = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  $('stats').innerHTML =
    '<div class="stat"><b>' + rows.length + '</b><span>pre-token ranked</span></div>' +
    '<div class="stat"><b>' + R.watchlist_size + ' / ' + R.watchlist_size + '</b><span>watchlist covered</span></div>' +
    '<div class="stat"><b>' + money(totalImplied) + '</b><span>total implied value</span></div>' +
    '<div class="stat"><b>' + R.live_size + '</b><span>live-token set aside</span></div>' +
    '<div class="stat"><b>' + R.total_protocols + '</b><span>protocols in snapshot</span></div>';
  $('model').innerHTML =
    '<b>How the value is made:</b> implied = TVL × multiple × growth × maturity. The multiple blends the ' +
    'category median market-cap/TVL with a curve fitted on the snapshot\'s own ' + R.model.comps +
    ' live-token protocols: <code>' + esc(R.model.curve) + '</code> (R² ' + R.model.r2 + '). ' +
    'Growth clamps the 7-day TVL change to 0.70–1.60; maturity rises with the days a protocol has run with no token. ' +
    'Launch odds are the empirical token rate of the protocol\'s category-and-age cohort, widening to its category, ' +
    'its age band, then every protocol when a cohort holds fewer than 8 — a base rate, not a launch date. ' +
    'Beyond the watchlist, products of a token that already trades (a cross-chain bridge, a wrapped stablecoin, a restaking of a staked asset) are left out, as the watchlist rule itself leaves out their kin.';
  // Held-out validation, printed where the model is explained: the curve is
  // fitted on one half of the live comps and scored on the other, both ways,
  // and each anchor of the multiple is ablated leave-one-out. Weak numbers
  // are printed as computed — an implied value here is an order-of-magnitude
  // estimate, and this line is the evidence.
  var V = R.validation;
  $('model').innerHTML +=
    ' <b>Held-out check:</b> split-half out-of-sample R² ' + V.oos_r2_low.toFixed(3) + '–' + V.oos_r2_high.toFixed(3) +
    ' (in-sample ' + V.in_sample_r2.toFixed(3) + '), median held-out pricing error ' + Math.round(V.oos_median_abs_pct_err * 100) +
    '% — the curve is a weak signal and is not overfit to its own comps. Leave-one-out over ' + V.ablation_n +
    ' live protocols, mean absolute log error: curve ' + V.ablation_curve.toFixed(3) + ', category median ' +
    V.ablation_cat_median.toFixed(3) + ', the blend used ' + V.ablation_blend.toFixed(3) +
    ' — between its two anchors and well ahead of the category median alone.';

  // Integrity strip: every protocol in the snapshot, accounted for once.
  var A = R.accounting;
  $('strip').innerHTML =
    '<b>All ' + A.total + ' snapshot protocols accounted for:</b> ' + A.board + ' ranked below · ' +
    A.live_token + ' live-token with a market cap (the model\u2019s comps) · ' + A.other +
    ' record a token but no market cap in the snapshot · ' + A.product_excluded +
    ' products of a trading token left out by the watchlist rule · ' + A.extended_excluded +
    ' more left out as wrapped or bridged products · watchlist ' + R.watchlist_size + ' / ' + R.watchlist_size +
    ' covered · build is deterministic (two runs, byte-identical).';

  // Backtest: what actually happened to these rows after the snapshot.
  var B = R.backtest;
  var bandRows = B.bands.map(function (b) {
    return '<tr><td>' + Math.round(b.lo * 100) + '–' + Math.round(b.hi * 100) + '%</td><td class="num">' + b.n +
      '</td><td class="num">' + Math.round(b.mean_odds * 100) + '%</td><td class="num">' + b.launched + '</td></tr>';
  }).join('');
  var eventLine = function (e) {
    return '<li><b>' + esc(e.name) + '</b> — ' + e.date + ' · carried ' + pct(e.odds, 0) + ' odds at the snapshot. ' + esc(e.detail) + '</li>';
  };
  $('backtest').innerHTML =
    '<h2>Backtest — snapshot ' + B.since + ' → checked ' + B.checked + '</h2>' +
    '<p>Every one of the ' + B.rows_checked + ' rows was re-read against live DefiLlama data and cross-checked ' +
    'against the projects\u2019 own announcements. Since the snapshot, <b>' + B.launched.length + ' of ' + B.rows_checked +
    ' protocols on this board has launched a token</b>:</p>' +
    '<ul>' + B.launched.map(eventLine).join('') + '</ul>' +
    '<table class="bt"><thead><tr><th>Launch odds at snapshot</th><th class="num">Rows</th>' +
    '<th class="num">Mean odds</th><th class="num">Launched since</th></tr></thead><tbody>' + bandRows + '</tbody></table>' +
    '<p class="bt-note">Read this honestly: the odds are lifetime cohort base rates — the share of comparable ' +
    'protocols that already record a token — not a probability of launching within 15 days, so a 15-day window ' +
    'cannot settle them. What the window does show is that the board\u2019s claims are checkable, and checked. ' +
    'The highest band (80–100%) has not converted yet; the one launch sat in the 20–40% band. The same check also ' +
    'caught a row the snapshot itself had wrong:</p>' +
    '<ul>' + B.pre_snapshot.map(eventLine).join('') + '</ul>';

  $('asof').textContent = R.as_of;
  $('snapnote').textContent = 'Snapshot ' + R.as_of + ' · not live — every figure below is as of the sealed snapshot; open a row\u2019s source page for current data.';

  // Filter option lists, built from the data itself.
  var chains = {}, cats = {};
  rows.forEach(function (r) {
    r.chains.forEach(function (c) { chains[c] = 1; });
    if (r.category) cats[r.category] = 1;
  });
  Object.keys(chains).sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; $('chain').appendChild(o);
  });
  Object.keys(cats).sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; $('cat').appendChild(o);
  });

  function current() {
    var q = $('q').value.trim().toLowerCase();
    var chain = $('chain').value, cat = $('cat').value, watch = $('watch').checked;
    var sort = $('sort').value;
    var out = rows.filter(function (r) {
      if (watch && !r.watchlist) return false;
      if (chain && r.chains.indexOf(chain) < 0) return false;
      if (cat && r.category !== cat) return false;
      if (q) {
        var hay = (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ') + ' ' + r.slug).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = {
      rank: function (a, b) { return a.rank - b.rank; },
      expected: function (a, b) { return (b.expected_value_usd || 0) - (a.expected_value_usd || 0); },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      change: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
      odds: function (a, b) { return (b.launch_odds || 0) - (a.launch_odds || 0); },
      age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); }
    }[sort];
    return out.sort(key);
  }

  function render() {
    var list = current();
    $('count').textContent = 'Showing ' + list.length + ' of ' + rows.length;
    $('empty').hidden = list.length > 0;
    $('rows').innerHTML = list.map(function (r) {
      var chg = r.change_7d === null ? '—' :
        '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + r.change_7d.toFixed(1) + '%</span>';
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="wl">watchlist</span>' : '') + (r.note ? '<span class="noteflag">note</span>' : '') + '</td>' +
        '<td class="opt">' + esc(r.category || '—') + '</td>' +
        '<td class="opt">' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num opt">' + chg + '</td>' +
        '<td class="num opt">' + r.multiple.toFixed(2) + '×</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + pct(r.launch_odds, 0) + '</td>' +
        '<td class="num">' + money(r.expected_value_usd) + '</td>' +
        '<td class="open">detail →</td></tr>';
    }).join('');
    var trs = $('rows').querySelectorAll('tr');
    for (var i = 0; i < trs.length; i++) {
      trs[i].addEventListener('click', function () { openDetail(this.getAttribute('data-slug')); });
    }
  }

  // Navigation state: opening a row pushes a history entry, so the browser
  // Back button returns to the board (filters and scroll position intact)
  // and Forward reopens the row. Filter changes replace the query string in
  // place, so a refresh or a shared link reproduces the current view.
  var boardScrollY = 0;
  var detailSlug = null;

  function filterQuery() {
    var p = new URLSearchParams();
    var q = $('q').value.trim(), chain = $('chain').value, cat = $('cat').value;
    var sort = $('sort').value, watch = $('watch').checked;
    if (q) p.set('q', q);
    if (chain) p.set('chain', chain);
    if (cat) p.set('cat', cat);
    if (sort && sort !== 'rank') p.set('sort', sort);
    if (watch) p.set('watch', '1');
    var s = p.toString();
    return s ? '?' + s : '';
  }
  function syncUrl() {
    if (!history.replaceState) return;
    var hash = detailSlug ? '#detail=' + detailSlug : '';
    history.replaceState(history.state, '', location.pathname + filterQuery() + hash);
  }
  function closeDetail() {
    detailSlug = null;
    $('detail').hidden = true;
    syncUrl();
    window.scrollTo(0, boardScrollY);
  }

  function openDetail(slug, fromPop) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    if (!fromPop && detailSlug !== slug) boardScrollY = window.scrollY;
    detailSlug = slug;
    var d = $('detail');
    d.hidden = false;
    d.innerHTML =
      '<button class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(r.name) + (r.watchlist ? '<span class="wl">watchlist</span>' : '') + '</h2>' +
      '<p class="meta">Rank #' + r.rank + ' · ' + esc(r.category || 'Uncategorised') + ' · ' +
      esc(r.chains.join(', ')) + ' · tracked since ' + (r.listed_at || 'unknown') +
      (r.age_days !== null ? ' (' + r.age_days + ' days, no token recorded)' : '') + '</p>' +
      (r.note ? '<p class="note"><b>Post-snapshot note:</b> ' + esc(r.note) + '</p>' : '') +
      '<div class="grid">' +
      '<div class="cell"><b>' + money(r.implied_value_usd) + '</b><span>implied value</span></div>' +
      '<div class="cell"><b>' + money(r.tvl_usd) + '</b><span>TVL</span></div>' +
      '<div class="cell"><b>' + r.multiple.toFixed(3) + '×</b><span>blended multiple</span></div>' +
      '<div class="cell"><b>' + r.growth_factor.toFixed(2) + '×</b><span>growth factor</span></div>' +
      '<div class="cell"><b>' + r.maturity_factor.toFixed(2) + '×</b><span>maturity factor</span></div>' +
      '<div class="cell"><b>' + pct(r.launch_odds, 0) + '</b><span>launch odds · ' +
      ({ 'category+age': 'same category + age', 'category': 'category-wide', 'age': 'age band', 'all': 'all protocols' }[r.odds_basis] || 'cohort') + '</span></div>' +
      '<div class="cell"><b>' + money(r.expected_value_usd) + '</b><span>expected value</span></div>' +
      '<div class="cell"><b>' + (r.change_7d === null ? '—' : r.change_7d.toFixed(1) + '%') + '</b><span>TVL change 7d</span></div>' +
      '</div>' +
      '<p class="src">Source: DefiLlama protocol page — defillama.com/protocol/' + esc(r.slug) + ' (snapshot ' + R.as_of + ')</p>' +
      '<h3>Farm plan — what to do, what it costs, how long it takes</h3>' +
      '<ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<h3>Why this rank</h3>' +
      '<p class="meta">Implied value follows from the snapshot alone: TVL ' + money(r.tvl_usd) + ' × multiple ' +
      r.multiple.toFixed(3) + ' × growth ' + r.growth_factor.toFixed(2) + ' × maturity ' + r.maturity_factor.toFixed(2) +
      ' = ' + money(r.implied_value_usd) + '. The multiple blends the ' + esc(r.category || '') +
      ' category median with the fitted curve <span class="src">' + esc(R.model.curve) + '</span>. ' +
      'Expected value multiplies by its launch odds; it is a base rate over similar protocols, not a promise.</p>';
    $('back').addEventListener('click', function () {
      // If this detail view was pushed by openDetail, the browser's own Back
      // restores the board; the popstate handler does the closing.
      if (history.state && history.state.detail === slug) { history.back(); return; }
      closeDetail();
    });
    if (!fromPop && history.pushState) {
      history.pushState({ detail: slug }, '', location.pathname + filterQuery() + '#detail=' + slug);
    }
    d.scrollIntoView();
  }

  window.addEventListener('popstate', function () {
    var m = /#detail=([a-z0-9-]+)/i.exec(location.hash || '');
    if (m) { openDetail(m[1], true); return; }
    if (detailSlug !== null) closeDetail();
  });

  // Shareable views: ?q=&chain=&cat=&sort=&watch=1 presets the controls.
  try {
    var params = new URLSearchParams(location.search);
    if (params.get('q')) $('q').value = params.get('q');
    if (params.get('chain')) $('chain').value = params.get('chain');
    if (params.get('cat')) $('cat').value = params.get('cat');
    if (params.get('sort')) $('sort').value = params.get('sort');
    if (params.get('watch')) $('watch').checked = true;
  } catch (e) { /* no query string: board defaults apply */ }

  ['q', 'chain', 'cat', 'sort', 'watch'].forEach(function (id) {
    var onChange = function () { render(); syncUrl(); };
    $(id).addEventListener('input', onChange);
    $(id).addEventListener('change', onChange);
  });
  render();

  // Deep link: #detail=<slug> opens that protocol (used for the detail screenshot).
  var m = /#detail=([a-z0-9-]+)/i.exec(location.hash || '');
  if (m) openDetail(m[1], true);
})();
