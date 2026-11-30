import './insights.js';
import './style.css';
import { loadAll } from './data.js';
import { createTwin } from './twin.js';
import { drawSpark, drawStrip, drawDepthProfile, drawTrace } from './charts.js';
import { SEV, RIG_STATE, ACTIVE_STATES, RULES, DISCLAIMER } from './knowledge.js';

const $ = sel => document.querySelector(sel);
const fmt = (v, d = 1) => (v == null || Number.isNaN(v) ? 'N/A' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ loading
const loadingText = $('#loadingText');
function fail(err) {
  console.error(err);
  $('.loading-card').classList.add('failed');
  loadingText.textContent = 'Digital Twin could not start';
  const box = $('#loadingError');
  box.hidden = false;
  box.textContent = String(err?.message || err);
}

async function boot() {
  const { traj, D, events, summary, npt, nptSummary, wds } = await loadAll(t => { loadingText.textContent = t; });
  loadingText.textContent = 'Building 3D scene…';
  await new Promise(r => requestAnimationFrame(r));
  start({ traj, D, events, summary, npt, nptSummary, wds });
  $('#loading').classList.add('done');
  setTimeout(() => $('#loading').remove(), 600);
}

// --------------------------------------------------------------------- app
function start({ traj, D, events, summary, npt, nptSummary, wds }) {
  const N = D.n;
  const stations = traj.trajectory;
  const twin = createTwin({ canvas: $('#viewport'), D, traj, events, npt, wds });

  // ---- state
  let pos = 0;              // fractional replay index
  let idx = -1;             // integer index currently rendered
  let playing = false;
  let pinnedId = null;      // EWS event pinned in decision support
  let pinnedNpt = null;     // confirmed NPT episode pinned in decision support
  let pinnedWd = null;      // withdrawal episode pinned in decision support
  let uiDirty = true;
  const doneActions = new Set();

  const byId = new Map(events.map(e => [e.id, e]));
  const nptById = new Map(npt.map(e => [e.id, e]));
  const wdById = new Map(wds.map(e => [e.id, e]));
  const nptAt = i => npt.find(e => i >= e.start && i <= e.end);
  const startMs = Date.parse(D.start_timestamp + 'Z');
  const clock = i => new Date(startMs + D.t[i] * 1000).toISOString().replace('T', ' ').slice(0, 16);
  const elapsed = i => {
    const s = D.t[i], d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return `Day ${d + 1} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };
  const activeAt = i => events.filter(e => i >= e.start && i <= e.end).sort((a, b) => b.severity - a.severity);

  // ---- static fields
  $('#points').textContent = N.toLocaleString() + ' (1-min sampling)';
  $('#ewsCount').textContent = events.length;
  const timeline = $('#timeline');
  timeline.max = N - 1;

  // ---- sensors
  const SENSORS = [
    ['rop', 'Rate of penetration', 'ft/hr', 1, 400, '#38bdf8'],
    ['wob', 'Weight on bit', 'klbs', 1, 150, '#a78bfa'],
    ['spp', 'Standpipe pressure', 'psi', 0, 5000, '#fb923c'],
    ['rpm', 'Rotary speed', 'rpm', 0, 200, '#34d399'],
    ['hl', 'Hook load', 'klbs', 1, 600, '#facc15'],
    ['pump', 'Pump output', 'gpm', 0, 1100, '#22d3ee'],
    ['tq', 'Rotary torque', '', 1, 60, '#f472b6'],
    ['mud', 'Active pit volume', 'bbl', 1, 700, '#94a3b8', false]
  ];
  const sensorBox = $('#sensors');
  SENSORS.forEach(([key, label, unit]) => {
    const row = document.createElement('div');
    row.className = 'metric sensor';
    row.innerHTML = `<div class="metric-name">${label.toUpperCase()}</div>
      <div class="metric-value" id="sv-${key}">--</div><canvas id="sc-${key}"></canvas>`;
    sensorBox.appendChild(row);
  });

  // ---- EWS list filters
  const ruleSel = $('#fRule');
  Object.entries(RULES).forEach(([k, r]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = r.title;
    ruleSel.appendChild(o);
  });
  const counts = [1, 2, 3].map(s => events.filter(e => e.severity === s).length);
  $('#ewsSummary').innerHTML = [1, 2, 3].map(s =>
    `<div class="sev-box s${s}"><b>${counts[s - 1]}</b><span>${SEV[s].name}</span></div>`).join('');

  const filtered = () => {
    const minSev = Number($('#fSev').value), rule = ruleSel.value;
    return events.filter(e => e.severity >= minSev && (!rule || e.rule === rule));
  };

  function renderEventList(i) {
    const list = filtered();
    const act = new Set(activeAt(i).map(e => e.id));
    $('#eventList').innerHTML = list.length ? list.map(e => `
      <div class="event ${e.id === pinnedId ? 'selected' : ''} ${act.has(e.id) ? 'now' : ''}" data-id="${e.id}">
        <i class="sd" style="background:${SEV[e.severity].color}"></i>
        <div class="t">${esc(RULES[e.rule].title)}</div>
        <div class="m">${esc(e.timestamp.replace('T', ' ').slice(0, 16))} · MD ${fmt(e.md_ft, 0)} ft · ${e.duration_min} min</div>
        <div class="tag" style="color:${SEV[e.severity].color}">${SEV[e.severity].name}</div>
      </div>`).join('') : '<div class="empty">No events match these filters.</div>';
  }
  $('#eventList').addEventListener('click', ev => {
    const el = ev.target.closest('.event');
    if (el) pinEvent(Number(el.dataset.id), true);
  });
  $('#fSev').addEventListener('change', () => renderEventList(Math.max(idx, 0)));
  ruleSel.addEventListener('change', () => renderEventList(Math.max(idx, 0)));

  // ---- confirmed NPT list (ground truth from the daily drilling report)
  $('#nptSummary').innerHTML = `<div class="npt-box"><b>${nptSummary.episodes}</b> NPT episodes · <b>${nptSummary.npt_hours} h</b> · ${nptSummary.operations} DDR operations.<br>
    Warning/critical alert in the 30 min before: <b>${nptSummary.detected_pre30} / ${nptSummary.episodes}</b>
    (a random minute would have one ${fmt(nptSummary.chance_pct, 0)}% of the time). Including watch-level: ${nptSummary.detected_pre30_any} / ${nptSummary.episodes}
    (chance ${fmt(nptSummary.chance_pct_any, 0)}%).<br><small>${esc(nptSummary.note)}</small></div>`;
  function renderNptList(i) {
    const cur = nptAt(i);
    $('#nptList').innerHTML = npt.map(e => `
      <div class="event npt ${e.id === pinnedNpt ? 'selected' : ''} ${cur && cur.id === e.id ? 'now' : ''}" data-npt="${e.id}">
        <i class="sd"></i>
        <div class="t">${esc(e.id)} · ${esc(e.label)}</div>
        <div class="m">${esc(e.start_ts.replace('T', ' ').slice(0, 16))} · ${e.duration_h} h · ${e.ews.detected ? 'EWS lead ' + e.ews.lead_min + ' min' : 'no EWS alert'}</div>
        <div class="tag">NPT</div>
      </div>`).join('');
  }
  $('#nptList').addEventListener('click', ev => {
    const el = ev.target.closest('[data-npt]');
    if (el) pinNpt(el.dataset.npt, true);
  });
  document.querySelectorAll('.seg-btn').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
    $('#listEws').hidden = b.dataset.list !== 'ews';
    $('#listNpt').hidden = b.dataset.list !== 'npt';
    $('#listWd').hidden = b.dataset.list !== 'wd';
  }));

  function renderWdList() {
    $('#wdList').innerHTML = wds.map(w => `
      <div class="event wd ${w.id === pinnedWd ? 'selected' : ''}" data-wd="${w.id}">
        <i class="sd"></i>
        <div class="t">W${w.id} · ${esc(w.sequence)} · ${esc(w.taxonomy)}</div>
        <div class="m">${esc(w.timestamp.slice(11, 19))} · MD ${fmt(w.md_ft, 0)} ft · ${esc(w.ews_relevance)}</div>
        <div class="tag">${w.clean ? 'CLEAN' : 'WD'}</div>
      </div>`).join('');
  }
  $('#wdList').addEventListener('click', ev => {
    const el = ev.target.closest('[data-wd]');
    if (el) pinWd(Number(el.dataset.wd), true);
  });

  // ---- tabs
  function openTab(name) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('active', p.id === 'pane-' + name));
    if (name === 'decision') renderDecision(true);
  }
  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => openTab(t.dataset.tab)));

  // ---------------------------------------------------------- decision support
  const stationNear = md => {
    let best = 0;
    for (let k = 1; k < stations.length; k++) {
      if (Math.abs((stations[k].md_ft ?? stations[k].MD_ft) - md) < Math.abs((stations[best].md_ft ?? stations[best].MD_ft) - md)) best = k;
    }
    return stations[best];
  };

  function related(ev) {
    return events.filter(o => o.id !== ev.id && o.start <= ev.end + 15 && o.end >= ev.start - 15 && o.rule !== 'DATA_QUALITY');
  }
  function combinedInsight(ev) {
    const set = new Set([ev.rule, ...related(ev).map(o => o.rule)]);
    const has = (...r) => r.every(x => set.has(x));
    const out = [];
    if (has('SPP_SPIKE', 'OVERPULL') || has('SPP_SPIKE', 'TORQUE_SPIKE'))
      out.push('Pressure rise together with drag/torque → pack-off or poor hole-cleaning risk is elevated.');
    if (has('OVERPULL', 'TORQUE_SPIKE'))
      out.push('Overpull and torque anomalies together → tight hole / stuck-pipe precursor pattern.');
    if (has('SPP_DROP', 'PIT_LOSS'))
      out.push('Pressure drop with pit loss → leak or lost-circulation is more likely than a pure sensor effect.');
    if (has('PIT_GAIN', 'SPP_DROP'))
      out.push('Pit gain with pressure drop → possible formation influx; prioritise a flow check.');
    if (has('PIT_GAIN', 'PIT_LOSS'))
      out.push('Loss followed by gain → possible ballooning; verify with flow-out trend.');
    return out;
  }

  const TRACES = [['rop', 'ROP', 'ft/h', '#38bdf8'], ['wob', 'WOB', 'klbs', '#a78bfa'], ['spp', 'SPP', 'psi', '#fb923c'],
    ['rpm', 'RPM', 'rpm', '#34d399'], ['hl', 'Hook load', 'klbs', '#facc15'], ['btb', 'Bit-to-bottom', 'ft', '#f472b6']];
  function wdCard(w) {
    const tr = w.trace, k0 = tr.t.indexOf(0);
    const cell = ([k, label, unit]) => {
      const a = tr[k][0], b = tr[k][Math.max(0, k0 - 1)];
      return `<div class="tcell"><span>${label}<b>${fmt(a, 0)} → ${fmt(b, 0)} ${unit}</b></span><canvas data-trace="${k}"></canvas></div>`;
    };
    const rel = w.ews_relevance;
    return `<div class="card">
      <h3><span class="sevtag wd">WD</span>W${w.id} · ${esc(w.taxonomy)}</h3>
      <small>${esc(w.sequence)} · ${esc(w.sequence_label)}</small>
      <h4>ANALYST ASSESSMENT <small>(notebook 02)</small></h4>
      <div class="kv"><span>EWS relevance</span><span>${esc(rel)}</span>
        <span>Clean episode</span><span>${w.clean ? 'yes' : 'no (overlaps earlier withdrawal)'}</span></div>
      <h4>SENSORS: −120 s … +60 s <small>(red = withdrawal start; values: first → just before)</small></h4>
      <div class="tgrid">${TRACES.map(cell).join('')}</div>
      <h4>CONTEXT</h4>
      <div class="kv"><span>Time</span><span>${esc(w.timestamp.replace('T', ' '))}</span>
        <span>Bit depth</span><span>${fmt(w.md_ft, 0)} ft</span>
        <span>Part of</span><span>Operation ID153 → NPT E04</span></div>
      <p style="margin-top:10px;font-size:11px;color:var(--muted)">The replay runs at 1-minute resolution; this chart uses the original 10-second Pason samples.</p>
    </div>`;
  }
  function drawWdCharts() {
    if (pinnedWd == null) return;
    const w = wdById.get(pinnedWd);
    document.querySelectorAll('#decision canvas[data-trace]').forEach(c => {
      const t = TRACES.find(x => x[0] === c.dataset.trace);
      drawTrace(c, w.trace, t[0], t[3]);
    });
  }

  function nptCard(ep) {
    const alertsPre = ep.ews.alerts_pre30.map(id => byId.get(id)).filter(Boolean);
    const alertsDur = ep.ews.alerts_during.map(id => byId.get(id)).filter(Boolean);
    const cov = ep.pre_event_coverage_pct;
    const verdict = ep.ews.detected
      ? `<div class="verdict ok">✔ EWS raised <b>${alertsPre.map(a => esc(RULES[a.rule].title)).join(', ')}</b> ${ep.ews.lead_min} min before this NPT began (alert #${alertsPre.map(a => a.id).join(', #')}). Treat as a possible coincidence until more episodes confirm it.</div>`
      : `<div class="verdict miss">✖ No warning/critical EWS alert in the 30 min before this NPT.${(ep.ews.alerts_pre30_watch || []).length ? ' Only watch-level alert(s) (' + ep.ews.alerts_pre30_watch.map(id => esc(RULES[byId.get(id).rule].title)).join(', ') + '), consistent with chance.' : ''}${alertsDur.length ? ` ${alertsDur.length} alert(s) occurred during it.` : ''} Equipment, waiting and rig-state NPT often has no surface-sensor precursor.</div>`;
    const eWds = wds.filter(w => w.idx < ep.start && w.idx >= ep.start - 60);
    const pre = eWds.length ? `<h4>WITHDRAWAL EPISODES BEFORE THIS NPT <small>(notebook 02)</small></h4>` +
      eWds.map(w => `<div class="op pre"><button class="link-btn" data-act="pinWd" data-wd="${w.id}">⏵ ${esc(w.timestamp.slice(11, 19))}</button>${esc(w.sequence)} · ${esc(w.taxonomy)}</div>`).join('') : '';
    return `<div class="card">
      <h3><span class="sevtag npt">NPT</span>${esc(ep.id)} · ${esc(ep.label)}</h3>
      <small>Confirmed from the daily drilling report</small>
      ${ep.cause ? `<h4>RECORDED CAUSE</h4><p>${esc(ep.cause)}</p>` : ''}
      <h4>EWS VALIDATION</h4>${verdict}
      ${pre}
      <h4>CONTEXT</h4>
      <div class="kv">
        <span>Start</span><span>${esc(ep.start_ts.replace('T', ' ').slice(0, 16))}</span>
        <span>End</span><span>${esc(ep.end_ts.replace('T', ' ').slice(0, 16))}</span>
        <span>Duration</span><span>${ep.duration_h} h</span>
        <span>Bit depth at start</span><span>${fmt(ep.md_ft, 0)} ft</span>
        <span>Category</span><span>${esc(ep.categories.join(' / '))}</span>
        <span>Pre-event sensor coverage</span><span>5m ${fmt(cov['5m'], 0)}% · 15m ${fmt(cov['15m'], 0)}% · 30m ${fmt(cov['30m'], 0)}%</span>
      </div>
      <h4>DDR OPERATIONS (${ep.operations.length})</h4>
      ${ep.operations.map(o => `<div class="op"><small>${esc(o.start.slice(5, 16).replace('T', ' '))} → ${esc(o.end.slice(5, 16).replace('T', ' '))} · ${o.hours} h · ${esc(o.category)}</small>${esc(o.description.length > 220 ? o.description.slice(0, 220) + '…' : o.description)}</div>`).join('')}
    </div>`;
  }

  function eventCard(ev) {
    const r = RULES[ev.rule];
    const s = SEV[ev.severity];
    const i = ev.peak;
    const stn = stationNear(D.md[i]);
    const stnMd = stn.md_ft ?? stn.MD_ft;
    const hiDls = (stn.dls ?? 0) >= 2.5 && Math.abs(stnMd - D.md[i]) <= 150;
    const rel = related(ev);
    const insight = combinedInsight(ev);
    let evid = '';
    if (ev.evidence) {
      const { channel, unit, value, baseline } = ev.evidence;
      const isPit = ev.rule.startsWith('PIT_');
      const delta = value != null && baseline != null ? value - baseline : null;
      const pct = delta != null && baseline ? (delta / baseline) * 100 : null;
      evid = `<h4>EVIDENCE</h4><div class="kv">
        <span>${esc(channel)} at peak</span><span>${fmt(value, 1)} ${esc(unit)}</span>
        <span>${isPit ? '10 min earlier' : 'Local baseline'}</span><span>${fmt(baseline, 1)} ${esc(unit)}</span>
        <span>Deviation</span><span>${delta == null ? 'N/A' : (delta > 0 ? '+' : '') + fmt(delta, 1) + ' ' + unit}${!isPit && pct != null ? ` (${pct > 0 ? '+' : ''}${fmt(pct, 0)}%)` : ''}</span>
      </div>`;
    }
    const actions = r.actions.map((a, k) => {
      const key = `${ev.id}:${k}`;
      return `<label class="check"><input type="checkbox" data-key="${key}" ${doneActions.has(key) ? 'checked' : ''}><span>${esc(a)}</span></label>`;
    }).join('');

    return `<div class="card">
      <h3><span class="sevtag" style="background:${s.color}">${s.name}</span>${esc(r.title)}</h3>
      <small>${esc(r.group)} · event #${ev.id}</small>
      <h4>WHAT IT MEANS</h4><p>${esc(r.means)}</p>
      ${evid}
      <h4>CONTEXT AT PEAK</h4>
      <div class="kv">
        <span>Time</span><span>${esc(ev.timestamp.replace('T', ' ').slice(0, 16))}</span>
        <span>Duration</span><span>${ev.duration_min} min</span>
        <span>MD / TVD</span><span>${fmt(ev.md_ft, 0)} / ${fmt(ev.tvd_ft, 0)} ft</span>
        <span>Rig activity</span><span>${esc(RIG_STATE[ev.rig_state] ?? 'Unknown')}</span>
        <span>ROP / WOB</span><span>${fmt(D.rop[i], 0)} ft/h / ${fmt(D.wob[i], 0)} klbs</span>
        <span>SPP / Hook load</span><span>${fmt(D.spp[i], 0)} psi / ${fmt(D.hl[i], 0)} klbs</span>
        <span>Inclination</span><span>${fmt(stn.inclination_deg, 1)}° (survey @ ${fmt(stnMd, 0)} ft)</span>
        <span>Dogleg (DLS)</span><span>${fmt(stn.dls, 2)} °/100ft${hiDls ? ' ⚠ high' : ''}</span>
      </div>
      ${rel.length ? `<h4>RELATED INDICATORS (±15 min)</h4><ul>${rel.map(o => `<li>${esc(RULES[o.rule].title)} <small>(${SEV[o.severity].name.toLowerCase()})</small></li>`).join('')}</ul>` : ''}
      ${insight.length ? `<h4>COMBINED READING</h4><ul>${insight.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${hiDls ? '<h4>WELL-GEOMETRY NOTE</h4><p>This depth lies in a high-dogleg section – drag and torque are naturally higher here, so interpret overpull / torque alerts with that in mind.</p>' : ''}
      <h4>PROBABLE CAUSES</h4><ul>${r.causes.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      <h4>MITIGATION CHECKLIST</h4>${actions}
    </div>`;
  }

  let lastDecisionKey = '';
  function renderDecision(force = false) {
    const pane = $('#decision');
    const i = Math.max(idx, 0);
    const act = activeAt(i);
    const liveNpt = nptAt(i);
    const key = pinnedWd != null ? `w${pinnedWd}` : pinnedNpt != null ? `n${pinnedNpt}${(i >= nptById.get(pinnedNpt).start && i <= nptById.get(pinnedNpt).end) ? 'on' : 'off'}` : pinnedId != null ? `p${pinnedId}` : `l${act.map(e => e.id).join(',')}|${liveNpt ? liveNpt.id : ''}`;
    if (!force && key === lastDecisionKey) return;
    lastDecisionKey = key;
    let html = '';

    if (pinnedWd != null) {
      const w = wdById.get(pinnedWd);
      html += `<div class="d-status wd"><h2>Withdrawal W${w.id} of ${wds.length}</h2>
        <p>Bit pulled off bottom at ${esc(w.timestamp.slice(11, 19))} while drilling Operation ID153.</p></div>
        <button class="link-btn" data-act="live">● Back to live</button>
        <button class="link-btn" data-act="prevWd">‹ Previous</button>
        <button class="link-btn" data-act="nextWd">Next ›</button>
        <button class="link-btn" data-act="focus">◎ Focus camera</button>`;
      html += wdCard(w);
    } else if (pinnedNpt != null) {
      const ep = nptById.get(pinnedNpt);
      const now = i >= ep.start && i <= ep.end;
      html += `<div class="d-status npt"><h2>Confirmed NPT · ${esc(ep.id)}</h2>
        <p>${now ? 'This NPT episode is in progress at the current replay time.' : 'Reviewing a confirmed NPT episode.'}</p></div>
        <button class="link-btn" data-act="live">● Back to live</button>
        <button class="link-btn" data-act="gotoNpt">⏵ Jump to start</button>
        <button class="link-btn" data-act="preNpt">⏪ 30 min before</button>
        <button class="link-btn" data-act="focus">◎ Focus camera</button>`;
      html += nptCard(ep);
    } else if (pinnedId != null) {
      const ev = byId.get(pinnedId);
      html += `<div class="d-status sev${ev.severity}"><h2>Pinned event #${ev.id}</h2>
        <p>Reviewing a specific alert. ${act.some(a => a.id === ev.id) ? 'It is active at the current replay time.' : 'It is not active at the current replay time.'}</p></div>
        <button class="link-btn" data-act="live">● Back to live</button>
        <button class="link-btn" data-act="goto">⏵ Jump to event</button>
        <button class="link-btn" data-act="focus">◎ Focus camera</button>`;
      html += eventCard(ev);
    } else if (act.length) {
      const top = act[0];
      html += `<div class="d-status sev${top.severity}"><h2>${SEV[top.severity].name} · ${act.length} active indicator${act.length > 1 ? 's' : ''}</h2>
        <p>${SEV[top.severity].text}.</p></div>`;
      html += act.slice(0, 3).map(eventCard).join('');
      if (liveNpt) html += nptCard(liveNpt);
      if (act.length > 3) html += `<div class="empty">+ ${act.length - 3} more active – see the EWS tab.</div>`;
    } else {
      const next = events.find(e => e.start > i);
      if (liveNpt) html += `<div class="d-status npt"><h2>Confirmed NPT in progress · ${esc(liveNpt.id)}</h2><p>No EWS indicator is active, but the DDR records non-productive time at this moment.</p></div>` + nptCard(liveNpt);
      else html += `<div class="d-status sev0"><h2>NORMAL</h2><p>No early-warning indicator is active at this moment of the replay.
        Rig activity: <b>${esc(RIG_STATE[D.sup[i]] ?? 'Unknown')}</b>.</p></div>`;
      if (next) {
        html += `<div class="card"><h3>Next indicator ahead</h3>
          <p>${esc(RULES[next.rule].title)} (${SEV[next.severity].name.toLowerCase()}) at MD ${fmt(next.md_ft, 0)} ft,
          in about ${fmt((D.t[next.start] - D.t[i]) / 3600, 1)} h of rig time.</p>
          <h4>&nbsp;</h4><button class="link-btn" data-act="next">Jump to it</button></div>`;
      }
      html += `<div class="card"><h3>How to read this tab</h3>
        <p>When an indicator becomes active, this tab shows what it means, the evidence against the local baseline,
        the operational context (activity, depth, dogleg section), related indicators and a mitigation checklist.
        Click an event in the EWS tab or a marker in the 3D view to pin it here.</p></div>`;
    }
    html += `<div class="disclaimer">${esc(DISCLAIMER)}</div>`;
    pane.innerHTML = html;
    drawWdCharts();
  }
  $('#decision').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'live') { pinnedId = null; pinnedNpt = null; pinnedWd = null; twin.selectWd(null); renderWdList(); twin.selectMarker(null); twin.selectNpt(null); renderDecision(true); renderEventList(idx); renderNptList(idx); }
    if (a === 'pinWd') pinWd(Number(b.dataset.wd), true);
    if (a === 'prevWd' && pinnedWd > 1) pinWd(pinnedWd - 1, true);
    if (a === 'nextWd' && pinnedWd < wds.length) pinWd(pinnedWd + 1, true);
    if (a === 'gotoNpt') jumpTo(nptById.get(pinnedNpt).start);
    if (a === 'preNpt') jumpTo(nptById.get(pinnedNpt).start - 30);
    if (a === 'gotoIdx') { setPlaying(false); jumpTo(Number(b.dataset.idx)); }
    if (a === 'goto') jumpTo(byId.get(pinnedId).peak);
    if (a === 'focus') twin.focusBit(260);
    if (a === 'next') { const n = events.find(ev => ev.start > idx); if (n) pinEvent(n.id, true); }
  });
  $('#decision').addEventListener('change', e => {
    const k = e.target.dataset?.key;
    if (!k) return;
    e.target.checked ? doneActions.add(k) : doneActions.delete(k);
  });

  function pinEvent(id, jump) {
    pinnedId = id;
    pinnedNpt = null;
    pinnedWd = null;
    twin.selectWd(null);
    twin.selectNpt(null);
    twin.selectMarker(id);
    if (jump) {
      setPlaying(false);
      jumpTo(byId.get(id).peak);
      twin.focusBit(240);
    }
    openTab('decision');
    renderEventList(idx);
  }
  function pinWd(id, jump) {
    pinnedWd = id;
    pinnedNpt = null;
    pinnedId = null;
    twin.selectMarker(null);
    twin.selectNpt(null);
    twin.selectWd(id);
    if (jump) {
      setPlaying(false);
      jumpTo(wdById.get(id).idx);
      twin.focusBit(220);
    }
    openTab('decision');
    renderDecision(true);
    renderWdList();
  }

  function pinNpt(id, jump) {
    pinnedNpt = id;
    pinnedWd = null;
    twin.selectWd(null);
    pinnedId = null;
    twin.selectMarker(null);
    twin.selectNpt(id);
    if (jump) {
      setPlaying(false);
      jumpTo(nptById.get(id).start);
      twin.focusBit(300);
    }
    openTab('decision');
    renderNptList(idx);
  }
  twin.onPickEvent(id => pinEvent(id, true));
  twin.onPickNpt(id => pinNpt(id, true));
  twin.onPickWd(id => pinWd(id, true));

  // ------------------------------------------------------------- replay API
  function jumpTo(i) {
    pos = Math.max(0, Math.min(N - 1, i));
    uiDirty = true;
    syncFrame(true);
  }
  function setPlaying(p) {
    playing = p;
    $('#play').textContent = p ? 'Ⅱ Pause' : '▶ Play';
    if (p && (pinnedId != null || pinnedNpt != null || pinnedWd != null)) { pinnedId = null; pinnedNpt = null; pinnedWd = null; twin.selectWd(null); twin.selectMarker(null); twin.selectNpt(null); lastDecisionKey = ''; }
  }

  $('#play').addEventListener('click', () => {
    if (!playing && pos >= N - 1) pos = 0;
    setPlaying(!playing);
  });
  $('#reset').addEventListener('click', () => { setPlaying(false); jumpTo(0); });
  $('#overview').addEventListener('click', () => { $('#tgFollow').checked = false; twin.setFollow(false); twin.home(); });
  $('#focusBit').addEventListener('click', () => twin.focusBit(260));
  timeline.addEventListener('input', () => jumpTo(Number(timeline.value)));

  function step(dir) {
    const list = filtered();
    const cur = Math.floor(pos);
    const target = dir > 0 ? list.find(e => e.start > cur + 1) : [...list].reverse().find(e => e.start < cur - 1);
    if (target) pinEvent(target.id, true);
  }
  $('#nextAlert').addEventListener('click', () => step(1));
  $('#prevAlert').addEventListener('click', () => step(-1));
  $('#alertBanner').addEventListener('click', () => {
    const top = activeAt(Math.floor(pos))[0];
    if (top) { pinnedId = null; pinnedNpt = null; pinnedWd = null; twin.selectWd(null); twin.selectMarker(null); twin.selectNpt(null); openTab('decision'); renderDecision(true); }
  });

  const speedSel = $('#speed');
  $('#tgMarkers').addEventListener('change', e => twin.toggle('markers', e.target.checked));
  $('#tgWd').addEventListener('change', e => twin.toggle('wd', e.target.checked));
  $('#tgNpt').addEventListener('change', e => twin.toggle('npt', e.target.checked));
  $('#tgDls').addEventListener('change', e => twin.toggle('dls', e.target.checked));
  $('#tgRuler').addEventListener('change', e => twin.toggle('ruler', e.target.checked));
  $('#tgFollow').addEventListener('change', e => twin.setFollow(e.target.checked));
  $('#excavationMode').addEventListener('click', () => setMode('excavation'));
  $('#layersMode').addEventListener('click', () => setMode('layers'));
  function setMode(m) {
    $('#excavationMode').classList.toggle('active', m === 'excavation');
    $('#layersMode').classList.toggle('active', m === 'layers');
    twin.setViewMode(m);
  }
  twin.onLayerInfo(() => {});

  window.addEventListener('keydown', e => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && e.target.type !== 'checkbox') return;
    if (e.code === 'Space') { e.preventDefault(); $('#play').click(); }
    else if (e.code === 'ArrowRight') jumpTo(pos + (e.shiftKey ? 60 : 1));
    else if (e.code === 'ArrowLeft') jumpTo(pos - (e.shiftKey ? 60 : 1));
    else if (e.key === 'n' || e.key === 'N') step(1);
    else if (e.key === 'p' || e.key === 'P') step(-1);
  });

  // ------------------------------------------------------------- UI refresh
  function updateUI(i) {
    window.dispatchEvent(new CustomEvent('replay', { detail: i }));
    $('#md').textContent = fmt(D.md[i], 1) + ' ft';
    $('#tvd').textContent = fmt(D.tvd[i], 1) + ' ft';
    const st = RIG_STATE[D.sup[i]] ?? 'Unknown';
    $('#activity').innerHTML = `${esc(st)} <small>· bit ${D.onb[i] ? 'on' : 'off'} bottom · ${D.slip[i] ? 'in slips' : 'out of slips'}</small>`;

    SENSORS.forEach(([key, , unit, dec, cap, color, floor0 = true]) => {
      const v = D[key][i];
      const el = $('#sv-' + key);
      el.textContent = v == null ? 'N/A' : fmt(v, dec) + (unit ? ' ' + unit : '');
      el.classList.toggle('flag', D.sev[i] > 0 && (D.mask[i] & 0xff) > 0 && v != null && v > cap);
      drawSpark($('#sc-' + key), D, key, i, 120, { color, cap, floor0 });
    });

    const sev = D.sev[i];
    const chip = $('#statusChip');
    chip.className = 'chip sev' + sev;
    $('#statusText').textContent = SEV[sev].name;

    const curNpt = nptAt(i);
    $('#nptChip').hidden = !curNpt;
    if (curNpt) $('#nptText').textContent = 'NPT · ' + curNpt.id;
    const nk = curNpt ? curNpt.id : '';
    if (nk !== lastNptKey) { lastNptKey = nk; renderNptList(i); }

    const act = activeAt(i);
    const banner = $('#alertBanner');
    if (act.length) {
      const t = act[0];
      banner.hidden = false;
      banner.className = 'sev' + t.severity;
      banner.innerHTML = `<div><b style="color:${SEV[t.severity].color}">${SEV[t.severity].name}</b> · ${esc(RULES[t.rule].title)} · MD ${fmt(D.md[i], 0)} ft
        ${act.length > 1 ? `<small>+${act.length - 1} more indicator${act.length > 2 ? 's' : ''} · click for decision support</small>` : '<small>Click for decision support</small>'}</div>`;
    } else banner.hidden = true;

    $('#time').textContent = `${clock(i)} rig time · ${elapsed(i)} · point ${(i + 1).toLocaleString()} / ${N.toLocaleString()}`;
    timeline.value = i;
    renderDecision();
    if (i % 1 === 0) renderEventListLight(i);
  }

  // cheap refresh of the "now" highlight only when the active set changes
  let lastNptKey = '';
  let lastActiveKey = '';
  function renderEventListLight(i) {
    const key = activeAt(i).map(e => e.id).join(',');
    if (key !== lastActiveKey) { lastActiveKey = key; renderEventList(i); }
  }

  function syncFrame(force = false) {
    const i = Math.floor(pos);
    if (i !== idx || force) {
      idx = i;
      twin.setFrame(i);
      uiDirty = true;
    }
  }

  // ------------------------------------------------------------ static draws
  const redrawStatic = () => { drawDepthProfile($('#profile'), D); drawStrip($('#strip'), D, npt, wds); };
  redrawStatic();
  window.addEventListener('resize', redrawStatic);
  new ResizeObserver(redrawStatic).observe($('.timeline-wrap'));

  // ------------------------------------------------------------- main loop
  let last = performance.now(), lastUI = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = now - last;
    last = now;

    if (playing) {
      let rate = Number(speedSel.value);
      if ($('#skipIdle').checked && !ACTIVE_STATES.has(D.sup[idx])) rate *= 8;
      pos += (rate * Math.min(dt, 100)) / 1000;
      if (pos >= N - 1) { pos = N - 1; setPlaying(false); }
    }
    syncFrame();
    if (uiDirty && now - lastUI > 70) {
      updateUI(idx);
      lastUI = now;
      uiDirty = false;
    }
    twin.render(dt, now, playing);
  }

  syncFrame(true);
  updateUI(idx);
  renderEventList(0);
  renderNptList(0);
  renderWdList();
  renderDecision(true);
  requestAnimationFrame(loop);

  // handy for debugging / automated tests
  window.__twin = { jumpTo, pinEvent, pinNpt, pinWd, npt, wds, get index() { return idx; }, events, D, summary, setPlaying };
}

boot().catch(fail);
