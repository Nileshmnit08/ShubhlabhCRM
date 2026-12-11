import React, { useState, useEffect, useMemo } from 'react';
import { FileEdit, Check, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  INTERACTION_CHANNELS,
  INTERACTION_OUTCOMES,
  validateInteractionInput,
} from '../../lib/communicationHub';

export default function LogInteractionForm({
  customers = [],
  preselectedCustomerId = '',
  onSaveInteraction,
}) {
  const [customerSearch, setCustomerSearch] = useState('');
  const [partyId, setPartyId] = useState(preselectedCustomerId || '');
  const [channel, setChannel] = useState('Call');
  const [outcome, setOutcome] = useState('');
  const [nextFollowUpAt, setNextFollowUpAt] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (preselectedCustomerId) {
      setPartyId(preselectedCustomerId);
      const found = customers.find((c) => c.id === preselectedCustomerId);
      if (found) setCustomerSearch(found.display_name || '');
    }
  }, [preselectedCustomerId, customers]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 100);
    return customers
      .filter(
        (c) =>
          String(c.display_name || '').toLowerCase().includes(q) ||
          String(c.mobile || '').includes(q)
      )
      .slice(0, 100);
  }, [customers, customerSearch]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);

    const check = validateInteractionInput({
      partyId,
      channel,
      outcome,
      note,
      nextFollowUpAt,
    });
    if (!check.isValid) {
      setFeedback({ type: 'error', text: check.errors[0] });
      return;
    }

    setSubmitting(true);
    try {
      await onSaveInteraction({
        partyId,
        channel,
        outcome: outcome.trim(),
        note: note.trim(),
        nextFollowUpAt: nextFollowUpAt || null,
      });
      setOutcome('');
      setNextFollowUpAt('');
      setNote('');
      setFeedback({ type: 'success', text: 'Interaction update saved.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to save interaction.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '14px',
        padding: '1rem 1.15rem',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
        <FileEdit size={18} color="#16A34A" />
        <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#0F172A' }}>Log interaction</h3>
      </div>

      {feedback && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            padding: '0.55rem 0.75rem',
            borderRadius: '8px',
            marginBottom: '0.75rem',
            fontSize: '0.8rem',
            background: feedback.type === 'success' ? '#DCFCE7' : '#FEF2F2',
            color: feedback.type === 'success' ? '#15803D' : '#B91C1C',
            border: `1px solid ${feedback.type === 'success' ? '#BBF7D0' : '#FECACA'}`,
          }}
        >
          {feedback.type === 'success' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.75rem' }}>
        <div>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '0.25rem' }}>
            Customer <span style={{ color: '#DC2626' }}>*</span>
          </label>
          <input
            type="text"
            value={customerSearch}
            onChange={(e) => setCustomerSearch(e.target.value)}
            placeholder="Filter customer by name or mobile..."
            style={{
              width: '100%',
              padding: '0.42rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              fontSize: '0.82rem',
              marginBottom: '0.35rem',
            }}
          />
          <select
            value={partyId}
            onChange={(e) => setPartyId(e.target.value)}
            style={{
              width: '100%',
              padding: '0.45rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              fontSize: '0.84rem',
              background: '#FFFFFF',
            }}
          >
            <option value="">-- Select customer --</option>
            {filteredCustomers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name} {c.mobile ? `(${c.mobile})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '0.25rem' }}>
            Interaction type <span style={{ color: '#DC2626' }}>*</span>
          </label>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {INTERACTION_CHANNELS.map((ch) => {
              const active = channel === ch;
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannel(ch)}
                  style={{
                    flex: '1 1 auto',
                    padding: '0.4rem 0.6rem',
                    borderRadius: '8px',
                    border: active ? '1px solid #16A34A' : '1px solid #CBD5E1',
                    background: active ? '#DCFCE7' : '#FFFFFF',
                    color: active ? '#15803D' : '#334155',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {ch}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '0.25rem' }}>
              Outcome <span style={{ color: '#DC2626' }}>*</span>
            </label>
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              style={{
                width: '100%',
                padding: '0.45rem 0.55rem',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                fontSize: '0.82rem',
                background: '#FFFFFF',
              }}
            >
              <option value="">Select outcome</option>
              {INTERACTION_OUTCOMES.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '0.25rem' }}>
              Next follow-up date
            </label>
            <input
              type="datetime-local"
              value={nextFollowUpAt}
              onChange={(e) => setNextFollowUpAt(e.target.value)}
              style={{
                width: '100%',
                padding: '0.4rem 0.5rem',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                fontSize: '0.8rem',
              }}
            />
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '0.25rem' }}>
            Interaction note <span style={{ color: '#DC2626' }}>*</span>
          </label>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What was discussed?"
            style={{
              width: '100%',
              padding: '0.5rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              fontSize: '0.84rem',
              resize: 'vertical',
            }}
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.45rem',
            padding: '0.6rem 1rem',
            borderRadius: '10px',
            border: 'none',
            background: '#16A34A',
            color: '#FFFFFF',
            fontSize: '0.88rem',
            fontWeight: 700,
            cursor: submitting ? 'not-allowed' : 'pointer',
            opacity: submitting ? 0.65 : 1,
          }}
        >
          <Check size={16} />
          {submitting ? 'Saving...' : 'Save update'}
        </button>
      </form>
    </div>
  );
}
