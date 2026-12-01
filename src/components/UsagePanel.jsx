// src/components/UsagePanel.jsx
//
// Admin-only "Usage" panel: last 12 weeks of anonymous usage for this tenant,
// from the top-level "usage" collection (src/utils/usageLog.js). Weekly
// unique visitors (distinct sid across any event that week) as a bar chart,
// plus a small table of visits / Ask / Explain / exports / survey submissions.
// Admin activity (admin == true) is excluded by default.
//
// Query is tenant equality only (no composite index needed); the 12-week
// window is applied client-side. Loads on expand, refreshable.

import React, { useCallback, useMemo, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { usageTenantFor } from '../utils/usageLog';
import { CategoryBars } from './mf/charts';
import { useElementSize } from './mf/useElementSize';
import { MF } from '../theme/mfTokens';

const WEEKS = 12;
const COUNT_COLUMNS = [
  { key: 'visit', label: 'Visits' },
  { key: 'ask', label: 'Ask' },
  { key: 'explain', label: 'Explain' },
  { key: 'export', label: 'Exports' },
  { key: 'survey_submit', label: 'Surveys' }
];

// Monday 00:00 local of the week containing d.
function weekStart(d) {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() - ((out.getDay() + 6) % 7));
  return out;
}

function weekLabel(d) {
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function summarizeUsage(docs, { includeAdmin = false, now = new Date() } = {}) {
  const thisWeek = weekStart(now);
  const weeks = [];
  for (let i = WEEKS - 1; i >= 0; i -= 1) {
    const start = new Date(thisWeek);
    start.setDate(start.getDate() - i * 7);
    weeks.push({ start, sids: new Set(), counts: Object.fromEntries(COUNT_COLUMNS.map((c) => [c.key, 0])) });
  }
  const firstStart = weeks[0].start.getTime();
  docs.forEach((d) => {
    if (!includeAdmin && d.admin === true) return;
    const ts = d.ts?.toDate ? d.ts.toDate() : null;
    if (!ts || ts.getTime() < firstStart) return;
    const idx = Math.floor((weekStart(ts).getTime() - firstStart) / (7 * 86400000) + 0.5);
    const week = weeks[idx];
    if (!week) return;
    if (d.sid) week.sids.add(d.sid);
    if (d.event in week.counts) week.counts[d.event] += 1;
  });
  return weeks.map((w) => ({ start: w.start, label: weekLabel(w.start), unique: w.sids.size, ...w.counts }));
}

const cellStyle = { padding: '3px 4px', textAlign: 'right', borderBottom: `1px solid ${MF.line.hairline}` };

export default function UsagePanel({ universityId }) {
  const tenant = usageTenantFor(universityId);
  const [open, setOpen] = useState(false);
  const [includeAdmin, setIncludeAdmin] = useState(false);
  const [docs, setDocs] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [chartRef, chartSize] = useElementSize();

  const load = useCallback(async () => {
    if (!tenant) return;
    setLoading(true);
    setError('');
    try {
      const snap = await getDocs(query(collection(db, 'usage'), where('tenant', '==', tenant)));
      setDocs(snap.docs.map((d) => d.data()));
    } catch (err) {
      console.warn('Usage panel: load failed', err);
      setError('Could not load usage data.');
    } finally {
      setLoading(false);
    }
  }, [tenant]);

  const weeks = useMemo(() => (docs ? summarizeUsage(docs, { includeAdmin }) : []), [docs, includeAdmin]);

  const chartRows = useMemo(() => weeks.map((w) => ({
    key: w.start.toISOString(),
    label: w.label,
    value: w.unique,
    valueLabel: String(w.unique),
    color: MF.util.base,
    tooltip: {
      title: `Week of ${w.label}`,
      rows: [['Unique visitors', String(w.unique)], ...COUNT_COLUMNS.map((c) => [c.label, String(w[c.key])])]
    }
  })), [weeks]);

  if (!tenant) return null;

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next && !docs && !loading) load();
  };

  return (
    <div
      className="control-section"
      style={{ marginTop: 8, padding: 8, borderRadius: 8, border: `1px solid ${MF.line.border}`, background: MF.surface.card }}
    >
      <button
        type="button"
        onClick={toggleOpen}
        style={{ all: 'unset', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: 12.5, fontWeight: 600, color: MF.ink.primary }}
        aria-expanded={open}
      >
        <span>Usage</span>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div style={{ marginTop: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11.5, color: MF.ink.secondary }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={includeAdmin} onChange={(e) => setIncludeAdmin(e.target.checked)} />
              Include admin activity
            </label>
            <button className="btn" type="button" onClick={load} disabled={loading} style={{ fontSize: 11 }}>
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
          {error && <div style={{ marginTop: 6, fontSize: 11, color: MF.status.error }}>{error}</div>}
          {docs && (
            <>
              <div style={{ marginTop: 8, fontSize: 11.5, fontWeight: 600, color: MF.ink.secondary }}>
                Weekly unique visitors (last {WEEKS} weeks)
              </div>
              <div ref={chartRef} style={{ marginTop: 4, width: '100%' }}>
                {chartSize?.width > 0 && (
                  <CategoryBars width={chartSize.width} rows={chartRows} ariaLabel="Weekly unique visitors, last 12 weeks" />
                )}
              </div>
              <table style={{ marginTop: 8, width: '100%', borderCollapse: 'collapse', fontSize: 11, color: MF.ink.secondary, fontVariantNumeric: 'tabular-nums' }}>
                <thead>
                  <tr>
                    <th style={{ ...cellStyle, textAlign: 'left' }}>Week of</th>
                    <th style={cellStyle} title="Distinct visitors (anonymous browser IDs)">Uniq</th>
                    {COUNT_COLUMNS.map((c) => <th key={c.key} style={cellStyle}>{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {[...weeks].reverse().map((w) => (
                    <tr key={w.start.toISOString()}>
                      <td style={{ ...cellStyle, textAlign: 'left' }}>{w.label}</td>
                      <td style={cellStyle}>{w.unique}</td>
                      {COUNT_COLUMNS.map((c) => <td key={c.key} style={cellStyle}>{w[c.key]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: 4, fontSize: 10.5, color: MF.ink.muted }}>
                Anonymous: one browser = one visitor. Visits count once per browser per day.
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
