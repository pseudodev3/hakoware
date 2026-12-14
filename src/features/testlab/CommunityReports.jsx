import React, { useEffect, useState } from 'react';
import { Ban, Check } from 'lucide-react';
import { api } from '../../lib/api';
import { setFounderUserSuspension } from '../../services/founderAdminService';

export const CommunityReports = ({ refreshKey = 0, showToast, onModerationChanged, onCountChange }) => {
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [suspendReportId, setSuspendReportId] = useState('');
  const [suspendReason, setSuspendReason] = useState('');

  const syncReports = (list) => {
    setReports(list);
    onCountChange?.(Array.isArray(list) ? list.length : 0);
  };

  const reload = async () => {
    const value = await api.get('/people/reports');
    syncReports(value);
  };

  useEffect(() => {
    let active = true;
    api.get('/people/reports')
      .then((value) => {
        if (active) {
          syncReports(value);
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
      await reload();
      showToast?.('Report marked reviewed.', 'SUCCESS');
    } catch (err) {
      setError(err.message || 'Could not mark report reviewed.');
    } finally {
      setBusyId('');
    }
  };

  const suspendReportedUser = async (event, report) => {
    event.preventDefault();
    const targetId = report?.targetId?._id;
    if (!targetId || busyId) return;
    setBusyId(report._id);
    setError('');
    try {
      await setFounderUserSuspension(targetId, true, suspendReason.trim() || report.reason);
      setSuspendReportId('');
      setSuspendReason('');
      await reload();
      onModerationChanged?.();
      showToast?.(`@${report.targetId?.username || 'Account'} suspended and report closed.`, 'SUCCESS');
    } catch (err) {
      setError(err.message || 'Could not suspend reported account.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="fc-block" aria-label="Community reports">
      <div className="fc-block-head">
        <div>
          <h2>Reports</h2>
          <p>Suspensions are available only when an open report exists.</p>
        </div>
      </div>

      {!reports && !error && <p className="fc-empty" role="status">Loading reports…</p>}
      {error && <p className="fc-error" role="alert">{error}</p>}
      {reports && reports.length === 0 && (
        <p className="fc-empty">All clear. No open reports right now.</p>
      )}
      {reports && reports.length > 0 && (
        <div className="fc-list">
          {reports.map((report) => {
            const targetHandle = report.targetId?.username ? `@${report.targetId.username}` : 'this account';
            const expanding = suspendReportId === report._id;
            return (
              <article className="fc-list-item" key={report._id}>
                <div className="fc-row">
                  <div className="fc-row-copy">
                    <div className="fc-row-title">
                      <strong>@{report.reporterId?.username || 'unknown'} reported {targetHandle}</strong>
                      <span>{report.reason} · {new Date(report.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                    </div>
                    {report.note && <p className="fc-report-note">{report.note}</p>}
                  </div>
                  <div className="fc-row-actions">
                    <button
                      type="button"
                      className="fc-btn"
                      disabled={Boolean(busyId)}
                      onClick={() => void review(report._id)}
                    >
                      <Check size={14} aria-hidden="true" />
                      <span>{busyId === report._id ? 'Saving…' : 'Mark reviewed'}</span>
                    </button>
                    {report.targetId?._id && (
                      <button
                        type="button"
                        className="fc-btn is-danger"
                        disabled={Boolean(busyId)}
                        onClick={() => {
                          setSuspendReportId(expanding ? '' : report._id);
                          setSuspendReason('');
                        }}
                      >
                        <Ban size={14} aria-hidden="true" />
                        <span>Suspend</span>
                      </button>
                    )}
                  </div>
                </div>

                {expanding && (
                  <form className="fc-drawer" onSubmit={(event) => void suspendReportedUser(event, report)}>
                    <label className="fc-sr-only" htmlFor={`reason-${report._id}`}>Suspension reason</label>
                    <input
                      id={`reason-${report._id}`}
                      type="text"
                      maxLength={200}
                      value={suspendReason}
                      onChange={(event) => setSuspendReason(event.target.value)}
                      placeholder={`Optional reason shown to ${targetHandle} on login (defaults to ${report.reason})`}
                    />
                    <div className="fc-drawer-foot">
                      <button type="button" className="fc-btn is-ghost" onClick={() => setSuspendReportId('')}>Cancel</button>
                      <button type="submit" className="fc-btn is-danger" disabled={Boolean(busyId)}>
                        Confirm suspend {targetHandle}
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
