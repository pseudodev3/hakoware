import React, { useEffect, useState } from 'react';
import { Ban, Check, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { setFounderUserSuspension } from '../../services/founderAdminService';

export const CommunityReports = ({ refreshKey = 0, showToast, onModerationChanged }) => {
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [suspendReportId, setSuspendReportId] = useState('');
  const [suspendReason, setSuspendReason] = useState('');

  const reload = async () => {
    const value = await api.get('/people/reports');
    setReports(value);
  };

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
        <p className="founder-section-note">
          Review reports here. Accounts can only be suspended when an open report exists; marking reviewed closes a report without affecting either account.
        </p>
      </div>

      {!reports && !error && <p className="founder-muted" role="status">Loading reports…</p>}
      {error && <p className="founder-error" role="alert">{error}</p>}
      {reports && reports.length === 0 && (
        <p className="founder-quiet-empty">No open reports waiting.</p>
      )}
      {reports && reports.length > 0 && (
        <div className="founder-report-list">
          {reports.map((report) => {
            const targetHandle = report.targetId?.username ? `@${report.targetId.username}` : 'this account';
            const expanding = suspendReportId === report._id;
            return (
              <article className="founder-report-item" key={report._id}>
                <div className="founder-report-row">
                  <div className="founder-report-copy">
                    <div className="founder-report-meta">
                      <strong>@{report.reporterId?.username || 'unknown'} reported {targetHandle}</strong>
                      <span>{report.reason} · {new Date(report.createdAt).toLocaleString()}</span>
                    </div>
                    {report.note && <p>{report.note}</p>}
                  </div>
                  <div className="founder-user-actions">
                    <button
                      type="button"
                      className="founder-action-btn"
                      disabled={Boolean(busyId)}
                      onClick={() => void review(report._id)}
                    >
                      <Check size={14} aria-hidden="true" />
                      <span>{busyId === report._id ? 'Saving…' : 'Mark reviewed'}</span>
                    </button>
                    {report.targetId?._id && (
                      <button
                        type="button"
                        className="founder-action-btn is-danger"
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
                  <form className="founder-inline-drawer" onSubmit={(event) => void suspendReportedUser(event, report)}>
                    <input
                      type="text"
                      maxLength={200}
                      value={suspendReason}
                      onChange={(event) => setSuspendReason(event.target.value)}
                      placeholder={`Optional reason shown to ${targetHandle} on login (defaults to ${report.reason})`}
                      aria-label="Suspension reason"
                    />
                    <div className="founder-drawer-actions">
                      <button type="button" className="founder-chip-btn" onClick={() => setSuspendReportId('')}>Cancel</button>
                      <button type="submit" className="founder-action-btn is-danger" disabled={Boolean(busyId)}>
                        <Ban size={14} aria-hidden="true" /> Confirm suspend {targetHandle}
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
