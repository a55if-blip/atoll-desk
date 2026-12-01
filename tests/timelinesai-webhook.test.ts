import test from 'node:test';
import assert from 'node:assert/strict';
import { constantTimeSecretMatch, shouldIgnoreTimelinesAiMessage, matchesConfiguredTimelinesAiSource, parseProviderTimestamp, isWithinTimelinesAiMessageLimit } from '../src/server/timelinesAiWebhook.ts';

test('TimelinesAI webhook URL secret requires a high-entropy configured secret', () => {
  const secret = 'a'.repeat(48);
  assert.equal(constantTimeSecretMatch(secret, secret), true);
  assert.equal(constantTimeSecretMatch('b'.repeat(48), secret), false);
  assert.equal(constantTimeSecretMatch('short', secret), false);
  assert.equal(constantTimeSecretMatch(secret, 'short'), false);
});


test('TimelinesAI ignores ordinary outbound echoes but accepts structured operator-posted MSRA lead batches', () => {
  assert.equal(shouldIgnoreTimelinesAiMessage(true, 0), true);
  assert.equal(shouldIgnoreTimelinesAiMessage(true, 1), false);
  assert.equal(shouldIgnoreTimelinesAiMessage(false, 0), false);
});


test('TimelinesAI source allowlist requires exact chat and account IDs', () => {
  assert.equal(matchesConfiguredTimelinesAiSource('63944051', '9609633388@s.whatsapp.net', '63944051', '9609633388@s.whatsapp.net'), true);
  assert.equal(matchesConfiguredTimelinesAiSource('63944051', '', '63944051', '9609633388@s.whatsapp.net'), false);
  assert.equal(matchesConfiguredTimelinesAiSource('other-chat', '9609633388@s.whatsapp.net', '63944051', '9609633388@s.whatsapp.net'), false);
  assert.equal(matchesConfiguredTimelinesAiSource('63944051', 'other-account', '63944051', '9609633388@s.whatsapp.net'), false);
  assert.equal(matchesConfiguredTimelinesAiSource('63944051', '9609633388@s.whatsapp.net', '', '9609633388@s.whatsapp.net'), false);
});

test('TimelinesAI provider timestamps accept ISO, Unix seconds and Unix milliseconds', () => {
  assert.equal(parseProviderTimestamp('2026-12-01T08:00:00.000Z')?.toISOString(), '2026-12-01T08:00:00.000Z');
  assert.equal(parseProviderTimestamp(1796112000)?.toISOString(), '2026-12-01T08:00:00.000Z');
  assert.equal(parseProviderTimestamp(1796112000000)?.toISOString(), '2026-12-01T08:00:00.000Z');
  assert.equal(parseProviderTimestamp('not-a-time'), null);
  assert.equal(parseProviderTimestamp(undefined), null);
});


test('TimelinesAI events require the exact configured group and WhatsApp account', () => {
  assert.equal(matchesConfiguredTimelinesAiSource('63944051', '9609633388@s.whatsapp.net', '63944051', '9609633388@s.whatsapp.net'), true);
  assert.equal(matchesConfiguredTimelinesAiSource('63944052', '9609633388@s.whatsapp.net', '63944051', '9609633388@s.whatsapp.net'), false);
  assert.equal(matchesConfiguredTimelinesAiSource('63944051', '', '63944051', '9609633388@s.whatsapp.net'), false);
});

test('TimelinesAI provider timestamps accept ISO and epoch values but reject invalid dates', () => {
  assert.equal(parseProviderTimestamp('2026-12-01T04:00:00Z')?.toISOString(), '2026-12-01T04:00:00.000Z');
  assert.equal(parseProviderTimestamp(1796097600)?.toISOString(), '2026-12-01T04:00:00.000Z');
  assert.equal(parseProviderTimestamp('not-a-date'), null);
});


test('TimelinesAI message limit counts UTF-8 bytes rather than JavaScript characters', () => {
  assert.equal(isWithinTimelinesAiMessageLimit('a'.repeat(100_000)), true);
  assert.equal(isWithinTimelinesAiMessageLimit('a'.repeat(100_001)), false);
  assert.equal(isWithinTimelinesAiMessageLimit('💩'.repeat(25_000)), true);
  assert.equal(isWithinTimelinesAiMessageLimit('💩'.repeat(25_001)), false);
});
