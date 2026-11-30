// Insights tab: EWS validation, NPT cost, emissions proxy, ROP/WOB benchmark, twin function map.
const el = document.getElementById('pane-insights');
const f1 = (x, d = 0) => Number(x).toLocaleString('en-US', { maximumFractionDigits: d });
const FN = [
  ['Imaginary', '3D wellbore, rig and illustrative strata', 'Scene'],
  ['Monitoring', 'Sensor sparklines, rig activity, depth', 'Monitor tab'],
  ['Recollection', 'Historical replay of 53,791 points, 9 withdrawals', 'Timeline'],
  ['Predictive', 'Rule-based early warning (not machine learning)', 'EWS tab'],
  ['Prescriptive', 'Cause and mitigation checklist per rule', 'Decision tab'],
  ['Autonomous', 'Not implemented; future work', '—']
];
fetch('/data/insights.json').then(r => r.json()).then(D => {
  const { ews, npt, emissions: em, bench } = D;
  const sev = ews.by_sev;
  el.innerHTML = `
  <details open><summary>Live at current replay point</summary><div id="live"><p>Press play to see the figures build up.</p></div></details>
  <details><summary>Early warning validation</summary>
    <p>${ews.alerts} alerts (${sev[3]} critical, ${sev[2]} warning, ${sev[1]} watch). Against ${ews.episodes} confirmed NPT episodes, ${ews.detected} had a warning/critical alert in the 30 min before (a random minute has one ${ews.chance}% of the time); ${ews.detected_any} including watch-level. ${ews.near_npt} alerts fell near NPT.</p>
    <table><tr><th>Episode</th><th>Hours</th><th>Flagged</th></tr>
    ${npt.episodes.map(e => `<tr><td title="${e.label}">${e.id} ${e.label.slice(0, 26)}${e.label.length > 26 ? '…' : ''}</td><td>${e.h}</td><td class="${e.detected ? 'ok' : 'no'}">${e.detected ? 'yes, ' + e.lead + ' min' : 'no'}</td></tr>`).join('')}</table>
    <p>Most NPT here is waiting or equipment failure, which leaves no surface-sensor trace.</p></details>
  <details><summary>NPT cost</summary>
    <p>${f1(npt.hours)} h of ${f1(npt.total_hours)} h reported (${f1(npt.hours / npt.total_hours * 100, 1)}%).</p>
    <label>Rig rate (USD/day, assumption) <input id="rate" type="number" value="25000"></label>
    <table id="nptT"></table></details>
  <details><summary>Emission proxy</summary>
    <label>Rated kW per genset (assumption) <input id="kw" type="number" value="${em.assumptions.rated_kw}"></label>
    <table id="emT"></table><p>${em.note} Fuel ${em.assumptions.sfc_l_per_kwh} L/kWh, ${em.assumptions.kg_co2_per_l} kg CO₂/L.</p></details>
  <details><summary>ROP/WOB by hole size</summary>
    <table><tr><th>Hole (in)</th><th>Hours</th><th>ROP ft/h</th><th>WOB klbs</th><th>ROP/WOB</th></tr>
    ${bench.map(b => `<tr><td>${b.dia}</td><td>${b.hours}</td><td>${b.rop}</td><td>${b.wob}</td><td>${b.eff}</td></tr>`).join('')}</table>
    <p>Median of on-bottom drilling samples. Descriptive only, no ROP prediction.</p></details>
  <details><summary>Digital twin functions</summary>
    <table>${FN.map(r => `<tr><td>${r[0]}</td><td style="text-align:left">${r[1]}</td></tr>`).join('')}</table></details>`;
  const nT = el.querySelector('#nptT'), eT = el.querySelector('#emT'), rate = el.querySelector('#rate'), kw = el.querySelector('#kw');
  const draw = () => {
    const r = +rate.value / 24;
    nT.innerHTML = '<tr><th>Category</th><th>Hours</th><th>USD</th></tr>' + npt.by_category.map(c => `<tr><td>${c.cat}</td><td>${c.h}</td><td>${f1(c.h * r)}</td></tr>`).join('') + `<tr><th>Total</th><th>${f1(npt.hours)}</th><th>${f1(npt.hours * r)}</th></tr>`;
    const k = +kw.value / em.assumptions.rated_kw, a = em.assumptions;
    const rows = em.rows.map(x => ({ ...x, t: x.kwh * k * a.sfc_l_per_kwh * a.kg_co2_per_l / 1000 })), tot = rows.reduce((s, x) => s + x.t, 0);
    eT.innerHTML = '<tr><th>Rig state</th><th>Hours</th><th>t CO₂</th><th>Share</th></tr>' + rows.map(x => `<tr><td>${x.state}</td><td>${x.hours}</td><td>${f1(x.t, 1)}</td><td>${f1(x.t / tot * 100)}%</td></tr>`).join('');
  };
  rate.oninput = kw.oninput = draw; draw();
});

Promise.all(['insights_live', 'ews_events', 'npt_events'].map(n => fetch(`/data/${n}.json`).then(r => r.json()))).then(([L, E, N]) => {
  window.addEventListener('replay', e => {
    const live = document.getElementById('live'); if (!live) return;
    const i = e.detail, c = [0, 0, 0, 0];
    for (const x of E.events) if (x.start <= i) c[x.severity]++;
    let h = 0;
    for (const p of N.episodes) h += i >= p.end ? p.duration_h : i > p.start ? p.duration_h * (i - p.start) / (p.end - p.start) : 0;
    const rate = +(document.getElementById('rate')?.value || 25000) / 24, k = +(document.getElementById('kw')?.value || L.rated_kw) / L.rated_kw;
    const t = L.co2[i] * k / 1000, w = L.waste[i] * k / 1000;
    live.innerHTML = `<table>
      <tr><td>Alerts so far</td><td>${c[1] + c[2] + c[3]} (${c[3]} critical, ${c[2]} warning, ${c[1]} watch)</td></tr>
      <tr><td>NPT elapsed</td><td>${f1(h, 1)} h · USD ${f1(h * rate)}</td></tr>
      <tr><td>CO₂ so far</td><td>${f1(t, 1)} t</td></tr>
      <tr><td>…while static or idle</td><td>${f1(w, 1)} t (${t > 0 ? f1(w / t * 100) : 0}%)</td></tr></table>`;
  });
});
