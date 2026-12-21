/* Wyoming reservoir storage dashboard.
   Normals (1991-2020 daily percentiles) come from data/reservoir_normals.json, built by build_normals.ipynb.
   Recent storage is fetched live from the Bureau of Reclamation RISE API. */
(function () {
  'use strict';
  var RISE = 'https://data.usbr.gov/rise/api/result';
  var CLASSES = [
    { max: 50, color: '#A9440F', label: 'Under 50%' },
    { max: 70, color: '#D9662F', label: '50 to 70%' },
    { max: 90, color: '#F0B48E', label: '70 to 90%' },
    { max: 110, color: '#C9D1D6', label: '90 to 110%' },
    { max: 130, color: '#8CC4C4', label: '110 to 130%' },
    { max: 150, color: '#2F8F96', label: '130 to 150%' },
    { max: Infinity, color: '#0B4F59', label: '150% or more' }
  ];
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return Math.round(n).toLocaleString(); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var md = function (d) { var s = d.toISOString().slice(5, 10); return s === '02-29' ? '02-28' : s; };
  var classFor = function (p) { if (p == null) return null; for (var i = 0; i < CLASSES.length; i++) if (p < CLASSES[i].max) return CLASSES[i]; };
  var short = function (n) { return n.replace(/\s*(Reservoir|Lake)?\s*(Dam)?\s*(and Powerplant|Dam and Powerplant|and Dam)?\s*(\([A-Z]+\))?\s*$/i, '').replace(/ Reservoir Dam$| Reservoir$/i, '').trim() || n; };

  var map = L.map('map', { zoomSnap: 0.25, scrollWheelZoom: false }).fitBounds([[40.99, -111.06], [45.01, -104.05]]);
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Relief: USGS The National Map · Data: U.S. Bureau of Reclamation', maxZoom: 12, opacity: 0.55
  }).addTo(map);
  fetch('../../explorer/data/wy-counties.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (g) {
    if (g) L.geoJSON(g, { interactive: false, style: { color: '#7C93A0', weight: 0.8, fill: false } }).addTo(map);
  }).catch(function () {});
  var markers = L.layerGroup().addTo(map);

  var all = [], selected = null;

  function liveSeries(res) {
    var after = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
    var url = RISE + '?itemId=' + res.storage_item_id + '&dateTime%5Bafter%5D=' + after + '&order%5BdateTime%5D=ASC&itemsPerPage=1000';
    return fetch(url, { headers: { Accept: 'application/vnd.api+json' } }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (js) {
      return js.data.map(function (d) { return { x: new Date(d.attributes.dateTime), y: d.attributes.result }; })
        .filter(function (p) { return p.y != null && p.y >= 0; });
    });
  }

  function summarize(r) {
    var s = r.series;
    if (!s || !s.length) return;
    var last = s[s.length - 1];
    r.now = last.y; r.date = last.x;
    var n = r.normals[md(last.x)];
    r.median = n ? n[2] : null;
    r.pct = (n && n[2] > 0) ? last.y / n[2] * 100 : null;
    var back = s.filter(function (p) { return p.x <= new Date(last.x.getTime() - 30 * 864e5); }).pop();
    r.change30 = back ? last.y - back.y : null;
  }

  function visible() {
    var b = $('basin').value;
    return all.filter(function (r) { return r.now != null && (b === 'all' || r.basin === b); });
  }

  function render() {
    var rows = visible();
    var withMed = rows.filter(function (r) { return r.median != null; });
    var tot = rows.reduce(function (a, r) { return a + r.now; }, 0);
    var totNow = withMed.reduce(function (a, r) { return a + r.now; }, 0), totMed = withMed.reduce(function (a, r) { return a + r.median; }, 0);
    $('k-total').textContent = fmt(tot);
    $('k-pct').textContent = totMed ? Math.round(totNow / totMed * 100) + '%' : 'n/a';
    $('k-above').textContent = withMed.filter(function (r) { return r.pct >= 100; }).length;
    $('k-below').textContent = withMed.filter(function (r) { return r.pct < 100; }).length;

    markers.clearLayers();
    var maxS = Math.max.apply(null, rows.map(function (r) { return r.now; }).concat([1]));
    rows.forEach(function (r) {
      var c = classFor(r.pct);
      L.circleMarker([r.lat, r.lon], {
        radius: 5 + 22 * Math.sqrt(r.now / maxS), weight: r === selected ? 3 : 1.5,
        color: r === selected ? '#152531' : '#ffffff', fillColor: c ? c.color : '#ffffff', fillOpacity: 0.9
      }).bindTooltip('<b>' + esc(short(r.name)) + '</b><br>' + fmt(r.now) + ' af' + (r.pct != null ? ' · ' + Math.round(r.pct) + '% of median' : ''), { direction: 'top' })
        .on('click', function () { select(r); }).addTo(markers);
    });

    var sorted = rows.slice().sort(function (a, b) { return (a.pct == null) - (b.pct == null) || (a.pct || 0) - (b.pct || 0); });
    var scaleMax = Math.max(200, Math.min(300, Math.max.apply(null, sorted.map(function (r) { return r.pct || 0; }))));
    $('bars').innerHTML = sorted.map(function (r, i) {
      var c = classFor(r.pct), w = r.pct == null ? 0 : Math.min(r.pct, scaleMax) / scaleMax * 100;
      return '<button class="bar-row' + (r === selected ? ' sel' : '') + '" data-i="' + all.indexOf(r) + '" role="listitem" title="' + esc(r.name) + '">' +
        '<span class="nm">' + esc(short(r.name)) + '</span><span class="bar-track">' +
        (c ? '<span class="bar-fill" style="width:' + w + '%;background:' + c.color + '"></span>' : '') +
        '<span class="bar-100" style="left:' + (100 / scaleMax * 100) + '%"></span></span>' +
        '<span class="v">' + (r.pct == null ? 'n/a' : Math.round(r.pct) + '%') + '</span></button>';
    }).join('') + '<p style="font-size:12px;color:var(--text-faint);margin:8px 4px 0;">Dashed line marks 100% (the median for the date). n/a: fewer than 20 years of 1991 to 2020 data for this date.</p>';
    Array.prototype.forEach.call(document.querySelectorAll('.bar-row'), function (b) {
      b.addEventListener('click', function () { select(all[+b.dataset.i]); });
    });

    document.querySelector('#tbl tbody').innerHTML = sorted.map(function (r) {
      return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.basin || '') + '</td><td>' + fmt(r.now) + '</td><td>' + r.date.toISOString().slice(0, 10) +
        '</td><td>' + (r.median == null ? 'n/a' : fmt(r.median)) + '</td><td>' + (r.pct == null ? 'n/a' : Math.round(r.pct) + '%') +
        '</td><td>' + (r.change30 == null ? 'n/a' : (r.change30 > 0 ? '+' : '') + fmt(r.change30)) + '</td><td>' + fmt(r.record_max_af) + ' (' + r.record_max_date.slice(0, 4) + ')</td></tr>';
    }).join('');
  }

  function select(r) {
    selected = r;
    render();
    $('d-name').textContent = r.name;
    $('d-sub').innerHTML = fmt(r.now) + ' acre-feet on ' + r.date.toISOString().slice(0, 10) +
      (r.pct != null ? ', <b>' + Math.round(r.pct) + '%</b> of the 1991 to 2020 median for the date (' + fmt(r.median) + ' af)' : '') +
      '. Record high ' + fmt(r.record_max_af) + ' af in ' + r.record_max_date.slice(0, 4) + '; record since ' + r.record_start.slice(0, 4) + '.';
    drawChart($('d-chart'), r);
  }

  function drawChart(el, r) {
    var W = 900, H = 260, m = { t: 12, r: 12, b: 26, l: 70 };
    var obs = r.series.filter(function (p) { return p.x >= new Date(r.date.getTime() - 365 * 864e5); });
    var days = obs.map(function (p) { var n = r.normals[md(p.x)]; return n ? { x: p.x, n: n } : null; }).filter(Boolean);
    var ys = obs.map(function (p) { return p.y; });
    days.forEach(function (d) { ys.push(d.n[0], d.n[4]); });
    var x0 = +obs[0].x, x1 = +obs[obs.length - 1].x, y1 = Math.max.apply(null, ys) * 1.05;
    var sx = function (x) { return m.l + (x - x0) / ((x1 - x0) || 1) * (W - m.l - m.r); };
    var sy = function (y) { return H - m.b - y / y1 * (H - m.t - m.b); };
    var area = function (lo, hi) {
      return days.length < 2 ? '' : 'M' + days.map(function (d) { return sx(d.x).toFixed(1) + ',' + sy(d.n[hi]).toFixed(1); }).join('L') +
        'L' + days.slice().reverse().map(function (d) { return sx(d.x).toFixed(1) + ',' + sy(d.n[lo]).toFixed(1); }).join('L') + 'Z';
    };
    var line = function (pts, f) { return 'M' + pts.map(function (p) { return sx(p.x).toFixed(1) + ',' + sy(f(p)).toFixed(1); }).join('L'); };
    var grid = [0, 0.25, 0.5, 0.75, 1].map(function (k) {
      var v = y1 * k;
      return '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + sy(v) + '" y2="' + sy(v) + '" stroke="#C3DCEA" stroke-width="0.6"/>' +
        '<text x="' + (m.l - 8) + '" y="' + (sy(v) + 4) + '" text-anchor="end" font-size="11" fill="#48606E">' + fmt(v) + '</text>';
    }).join('');
    var months = '', d = new Date(obs[0].x); d.setDate(1); d.setMonth(d.getMonth() + 1);
    for (; +d <= x1; d.setMonth(d.getMonth() + 2)) {
      months += '<text x="' + sx(+d) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11" fill="#48606E">' +
        d.toLocaleDateString([], { month: 'short', year: '2-digit' }) + '</text>';
    }
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Storage at ' + esc(r.name) + ' over the last year compared with normal">' + grid +
      '<path d="' + area(0, 4) + '" fill="#E6EFF6"/><path d="' + area(1, 3) + '" fill="#C9DEEC"/>' +
      (days.length > 1 ? '<path d="' + line(days, function (q) { return q.n[2]; }) + '" fill="none" stroke="#7C93A0" stroke-width="1.5" stroke-dasharray="5 4"/>' : '') +
      '<path d="' + line(obs, function (p) { return p.y; }) + '" fill="none" stroke="#116E7C" stroke-width="2"/>' + months +
      '<line id="hl" y1="' + m.t + '" y2="' + (H - m.b) + '" stroke="#152531" stroke-width="0.8" visibility="hidden"/>' +
      '<circle id="hd" r="4.5" fill="#116E7C" stroke="#fff" stroke-width="2" visibility="hidden"/>' +
      '<rect id="hit" x="' + m.l + '" y="0" width="' + (W - m.l - m.r) + '" height="' + H + '" fill="transparent"/></svg>' +
      '<div class="readout" id="ro">Hover over the chart for daily values.</div>' +
      '<div class="chart-key"><span class="k-obs">Storage, last 12 months</span><span class="k-med">1991 to 2020 median for the date</span>' +
      '<span class="k-b1">25th to 75th percentile</span><span class="k-b2">10th to 90th percentile</span></div>';
    var svg = el.querySelector('svg'), hl = el.querySelector('#hl'), hd = el.querySelector('#hd'), ro = el.querySelector('#ro');
    el.querySelector('#hit').addEventListener('mousemove', function (e) {
      var pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      var t = x0 + (pt.matrixTransform(svg.getScreenCTM().inverse()).x - m.l) / (W - m.l - m.r) * (x1 - x0);
      var p = obs.reduce(function (a, b) { return Math.abs(b.x - t) < Math.abs(a.x - t) ? b : a; });
      var n = r.normals[md(p.x)];
      hl.setAttribute('x1', sx(+p.x)); hl.setAttribute('x2', sx(+p.x)); hl.setAttribute('visibility', 'visible');
      hd.setAttribute('cx', sx(+p.x)); hd.setAttribute('cy', sy(p.y)); hd.setAttribute('visibility', 'visible');
      ro.textContent = p.x.toISOString().slice(0, 10) + ': ' + fmt(p.y) + ' af' + (n ? '  ·  median ' + fmt(n[2]) + ' af (' + Math.round(p.y / n[2] * 100) + '%)' : '');
    });
    el.querySelector('#hit').addEventListener('mouseleave', function () { hl.setAttribute('visibility', 'hidden'); hd.setAttribute('visibility', 'hidden'); });
  }

  fetch('data/reservoir_normals.json').then(function (r) { return r.json(); }).then(function (meta) {
    all = meta.reservoirs;
    var basins = Array.from(new Set(all.map(function (r) { return r.basin; }).filter(Boolean))).sort();
    $('basin').insertAdjacentHTML('beforeend', basins.map(function (b) { return '<option value="' + esc(b) + '">' + esc(b) + '</option>'; }).join(''));
    $('basin').addEventListener('change', render);
    // RISE throttles bursts, so load a few reservoirs at a time and retry a failed one twice.
    function load(r, tries) {
      return liveSeries(r).then(function (s) { r.series = s; summarize(r); }, function (e) {
        if (tries <= 0) throw e;
        return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { return load(r, tries - 1); });
      });
    }
    var queue = all.slice(), failed = 0;
    function worker() {
      var r = queue.shift();
      if (!r) return Promise.resolve();
      return load(r, 2).catch(function (e) { failed++; console.warn('RISE load failed for', r.name, e); }).then(worker);
    }
    return Promise.all([worker(), worker(), worker(), worker()]).then(function () { return failed; });
  }).then(function (failed) {
    // When RISE is down or some reservoirs fail, fill them from the saved snapshot (data/recent_snapshot.json),
    // which the build notebook and a daily GitHub Action refresh. The status line says which source is shown.
    if (!failed) return { failed: 0, snap: 0, built: null };
    return fetch('data/recent_snapshot.json').then(function (r) { if (!r.ok) throw new Error('no snapshot'); return r.json(); }).then(function (snap) {
      var used = 0;
      all.forEach(function (r) {
        var s = snap.series[String(r.location_id)];
        if (r.now != null || !s || !s.length) return;
        r.series = s.map(function (p) { return { x: new Date(p[0] + 'T00:00:00Z'), y: p[1] }; });
        r.fromSnapshot = true; summarize(r); used++;
      });
      return { failed: failed - used, snap: used, built: snap.built_utc };
    }).catch(function () { return { failed: failed, snap: 0, built: null }; });
  }).then(function (st) {
    var ok = all.filter(function (r) { return r.now != null; });
    if (!ok.length) throw new Error('none');
    var live = ok.filter(function (r) { return !r.fromSnapshot; });
    var msg;
    if (!live.length) {
      var through = new Date(Math.max.apply(null, ok.map(function (r) { return +r.date; })));
      msg = 'The Bureau of Reclamation live service is not responding, so this shows the saved snapshot (data through ' + through.toISOString().slice(0, 10) + ', saved ' + String(st.built).slice(0, 10) + ').';
    } else {
      var latest = new Date(Math.max.apply(null, live.map(function (r) { return +r.date; })));
      msg = 'Live data through ' + latest.toISOString().slice(0, 10) + ' for ' + live.length + ' reservoirs' +
        (st.snap ? '; ' + st.snap + ' from the saved snapshot of ' + String(st.built).slice(0, 10) : '') +
        (st.failed ? ' (' + st.failed + ' could not be loaded)' : '') + '.';
    }
    $('status').textContent = msg;
    render();
    var h = decodeURIComponent(location.hash.slice(1));
    var pick = ok.filter(function (r) { return String(r.location_id) === h; })[0] ||
      ok.slice().sort(function (a, b) { return b.now - a.now; })[0];
    select(pick);
  }).catch(function () {
    $('status').className = 'dash-status err';
    $('status').textContent = 'Live storage could not be loaded from the Bureau of Reclamation right now. Reload the page to try again.';
  });
})();
