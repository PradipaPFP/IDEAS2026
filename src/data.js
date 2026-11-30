// Loads the static datasets produced by tools/build_data.py (served from /public/data).

async function getJSON(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Cannot load ${url} (HTTP ${res.status}). Run: python3 tools/build_data.py`);
  }
  // Content-Type guard: vite returns index.html (200) for unknown paths.
  const type = res.headers.get('content-type') || '';
  if (type.includes('text/html')) {
    throw new Error(`${url} not found (server returned HTML). Run: python3 tools/build_data.py`);
  }
  onProgress?.(url);
  return res.json();
}

export async function loadAll(setStatus) {
  setStatus('Loading well trajectory…');
  const traj = await getJSON('/data/trajectory.json');

  setStatus('Loading 53,791-point replay…');
  const D = await getJSON('/data/replay.json');

  setStatus('Loading EWS events…');
  const ews = await getJSON('/data/ews_events.json');

  setStatus('Loading confirmed NPT episodes…');
  const nptData = await getJSON('/data/npt_events.json');

  if (!traj.trajectory?.length) throw new Error('Trajectory is empty');
  if (!D.n) throw new Error('Replay is empty');

  return { traj, D, events: ews.events, summary: ews.summary, npt: nptData.episodes, nptSummary: nptData.summary, wds: nptData.withdrawals ?? [] };
}
