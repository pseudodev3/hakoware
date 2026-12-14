import React, { useEffect, useState } from 'react';
import { Check, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';

export const CommunityReports = ({ refreshKey = 0 }) => {
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/people/reports')
      .then((value) => {
        if (active) {
          setReports(value);
          setError('');
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load community reports.');
      });
    return () => { active = false; };
  }, [refreshKey]);

  const review = async (id) => {
    if (busyId) return;
    setBusyId(id);
    setError('');
    try {
      await api.post(`/people/reports/${id}/review`, {});
      setReports(await api.get('/people/reports'));
    } catch (err) {
      setError(err.message || 'Could not mark report reviewed.');
    } finally {
      setBusyId('');
    }
  };

  const pendingCount = Array.isArray(reports) ? reports.length : 0;

  return (
    <section className="founder-section" aria-label="Community reports">
      <div className="founder-section-head">
        <div className="founder-section-title">
          <h2>Community reports</h2>
          {pendingCount > 0 && (
            <span className="founder-alert-count">
              <ShieldAlert size={13} aria-hidden="true" />
              {pendingCount} waiting
            </span>
          )}
        </div>
        <p className="founder-section-note">Marking a report reviewed records your review without modifying either account.</p>
      </div>

      {!reports && !error && <p className="founder-muted" role="status">Loading reports…</p>}
      {error && <p className="founder-error" role="alert">{error}</p>}
      {reports && reports.length === 0 && (
        <p className="founder-quiet-empty">No open reports waiting.</p>
      )}
      {reports && reports.length > 0 && (
        <div className="founder-report-list">
          {reports.map((report) => (
            <article className="founder-report-row" key={report._id}>
              <div className="founder-report-copy">
                <div className="founder-report-meta">
                  <strong>@{report.reporterId?.username || 'unknown'} reported @{report.targetId?.username || 'unknown'}</strong>
                  <span>{report.reason} · {new Date(report.createdAt).toLocaleString()}</span>
                </div>
                {report.note && <p>{report.note}</p>}
              </div>
              <button
                type="button"
                className="founder-action-btn"
                disabled={Boolean(busyId)}
                onClick={() => void review(report._id)}
              >
                <Check size={14} aria-hidden="true" />
                <span>{busyId === report._id ? 'Saving…' : 'Mark reviewed'}</span>
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
