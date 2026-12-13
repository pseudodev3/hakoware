import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countUnreadMessageNotifications,
  detectNewMessageAlerts,
  notificationFingerprint,
  parseMessageNotification,
  seedSeenMessageKeys
} from '../src/lib/messageNotifications.js';

test('seeds initial unread messages without triggering historical popups and alerts on new or updated messages', () => {
  const initial = [
    {
      _id: 'n1',
      type: 'CONTRACT_MESSAGE',
      title: 'Message from your friend',
      message: 'Maya Chen: old unread message',
      contractKey: 'contract-abc',
      focusEventId: 'e1',
      read: false,
      createdAt: '2026-12-13T10:00:00.000Z'
    }
  ];

  const seen = seedSeenMessageKeys(initial);
  const firstPass = detectNewMessageAlerts(initial, seen, null, true);
  assert.equal(firstPass.alerts.length, 0);

  // Same notification _id updated by backend upsert with a new message & focusEventId
  const updated = [
    {
      ...initial[0],
      message: 'Maya Chen: hey are you free for coffee?',
      focusEventId: 'e2',
      createdAt: '2026-12-13T10:05:00.000Z'
    }
  ];

  const secondPass = detectNewMessageAlerts(updated, firstPass.nextSeen, null, true);
  assert.equal(secondPass.alerts.length, 1);
  assert.equal(secondPass.alerts[0].focusEventId, 'e2');
  assert.notEqual(notificationFingerprint(initial[0]), notificationFingerprint(updated[0]));
});

test('suppresses alert popup when user is actively viewing that exact chat, but alerts when unfocused or elsewhere', () => {
  const incoming = [
    {
      _id: 'n2',
      type: 'CONTRACT_MESSAGE',
      message: 'Maya Chen: just landed!',
      contractKey: 'contract-abc',
      focusEventId: 'e9',
      read: false,
      createdAt: '2026-12-13T11:00:00.000Z'
    }
  ];

  const whileOpenFocused = detectNewMessageAlerts(incoming, new Set(), { contractKey: 'contract-abc' }, true);
  assert.equal(whileOpenFocused.alerts.length, 0);
  assert.equal(whileOpenFocused.activeChatUpdated.length, 1);

  const whileOpenUnfocused = detectNewMessageAlerts(incoming, new Set(), { contractKey: 'contract-abc' }, false);
  assert.equal(whileOpenUnfocused.alerts.length, 1);
  assert.equal(whileOpenUnfocused.activeChatUpdated.length, 0);

  const whileOtherChat = detectNewMessageAlerts(incoming, new Set(), { contractKey: 'contract-other' }, true);
  assert.equal(whileOtherChat.alerts.length, 1);
});

test('parses sender/preview cleanly and counts unread message notifications accurately', () => {
  const parsed = parseMessageNotification({ title: 'Message from your friend', message: 'Maya Chen: See you at 6!' });
  assert.deepEqual(parsed, { sender: 'Maya Chen', preview: 'See you at 6!' });

  const fallback = parseMessageNotification({ title: 'A new message', message: 'Lin Wei sent you a message.' });
  assert.deepEqual(fallback, { sender: 'A new message', preview: 'Lin Wei sent you a message.' });

  const list = [
    { _id: '1', type: 'CONTRACT_MESSAGE', read: false },
    { _id: '2', type: 'CONNECTION_MESSAGE', read: false },
    { _id: '3', type: 'CONTRACT_MESSAGE', read: true },
    { _id: '4', type: 'CHECKIN', read: false }
  ];
  assert.equal(countUnreadMessageNotifications(list), 2);
});
