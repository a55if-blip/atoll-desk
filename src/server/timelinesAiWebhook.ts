import crypto from 'node:crypto';
import type { Application, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { tenantAuditLog, tenantLeads, tenantProviderEvents, tenants } from '../db/schema.ts';
import { createTenantLeadIdentityHashes } from './tenantLeadIdentity.ts';
import { encryptLeadContact, parseLeadContactKeyring } from './tenantLeadContactCrypto.ts';
import { isPhoneCountryConsistent, normalizeEmailForMatch, normalizePhoneForMatch } from '../utils/contactIdentity.ts';
import { parseMsraEnquiryBatch } from '../utils/msraEnquiryParser.ts';

export function constantTimeSecretMatch(supplied: string, expected: string): boolean {
  const suppliedBytes = Buffer.from(supplied, 'utf8');
  const expectedBytes = Buffer.from(expected, 'utf8');
  if (expectedBytes.length < 32 || suppliedBytes.length !== expectedBytes.length) return false;
  return crypto.timingSafeEqual(suppliedBytes, expectedBytes);
}

export function matchesConfiguredTimelinesAiSource(
  chatId: string,
  accountId: string,
  expectedChatId: string,
  expectedAccountId: string,
): boolean {
  return Boolean(expectedChatId && expectedAccountId && chatId && accountId &&
    chatId === expectedChatId && accountId === expectedAccountId);
}

export function parseProviderTimestamp(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  let parsed: Date;
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return null;
    parsed = new Date(numeric < 100_000_000_000 ? numeric * 1000 : numeric);
  } else {
    parsed = new Date(String(value));
  }
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function isWithinTimelinesAiMessageLimit(messageText: string): boolean {
  return Buffer.byteLength(messageText, 'utf8') <= 100_000;
}

export function shouldIgnoreTimelinesAiMessage(fromMe: boolean, parsedLeadCount: number): boolean {
  // The MSRA Enquiries group contains operator-posted lead batches. Accept
  // those only when the strict parser finds structured leads; ignore ordinary
  // outbound echoes and replies from our own number.
  return fromMe && parsedLeadCount === 0;
}

function eventData(body: any) {
  return body?.data && typeof body.data === 'object' ? body.data : {};
}

/**
 * TimelinesAI does not currently sign webhook deliveries. Authentication is
 * therefore a high-entropy URL path secret. The endpoint is bound to one
 * configured group/account, deduplicates message UIDs, stores only HMAC hashes
 * and masked contact hints, and never sends messages.
 */
export function registerTimelinesAiWebhook(app: Application) {
  app.post('/api/webhooks/timelinesai/:secret', async (req: Request, res: Response) => {
    const expectedSecret = process.env.TIMELINESAI_WEBHOOK_SECRET || '';
    const suppliedSecret = String(req.params.secret || '');
    if (!constantTimeSecretMatch(suppliedSecret, expectedSecret)) return res.status(404).end();

    const eventType = String(req.body?.event_type || '');
    if (eventType !== 'message:received:new') {
      return res.status(200).json({ ok: true, ignored: 'unsupported_event' });
    }

    const data = eventData(req.body);
    const chatId = String(data.chat_id ?? data.chat?.id ?? '');
    const accountFromEvent = String(data.whatsapp_account_id ?? data.chat?.whatsapp_account_id ?? '');
    const expectedChatId = process.env.TIMELINESAI_MSRA_CHAT_ID || '';
    const expectedAccountId = process.env.TIMELINESAI_MSRA_WHATSAPP_ACCOUNT_ID || '';
    const tenantId = process.env.TIMELINESAI_MSRA_TENANT_ID || '';
    const identitySecret = process.env.CONTACT_HASH_SECRET || '';
    let contactEncryption: ReturnType<typeof parseLeadContactKeyring> | null = null;
    try {
      contactEncryption = parseLeadContactKeyring(process.env.LEAD_CONTACT_ENCRYPTION_KEYRING || '', process.env.LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID || '');
    } catch { /* fail closed below */ }

    if (!expectedChatId || !expectedAccountId || !tenantId || identitySecret.length < 32 || !contactEncryption) {
      return res.status(503).json({ ok: false, error: 'TimelinesAI webhook intake is not fully configured.' });
    }
    if (!matchesConfiguredTimelinesAiSource(chatId, accountFromEvent, expectedChatId, expectedAccountId)) {
      return res.status(200).json({ ok: true, ignored: 'unconfigured_chat_or_account' });
    }
    const fromMe = data.from_me === true || data.message?.from_me === true;

    const providerEventId = String(data.message_uid ?? data.uid ?? data.message?.message_uid ?? data.message?.uid ?? '').trim();
    if (!providerEventId || providerEventId.length > 200) {
      return res.status(400).json({ ok: false, error: 'Provider message UID is required.' });
    }
    const messageText = String(data.text ?? data.message?.text ?? '').trim();
    if (!isWithinTimelinesAiMessageLimit(messageText)) return res.status(413).json({ ok: false, error: 'WhatsApp message text exceeds the 100 KB intake limit.' });
    if (!messageText) return res.status(200).json({ ok: true, ignored: 'message_has_no_text' });

    const providerOccurredAt = parseProviderTimestamp(data.timestamp ?? data.message?.timestamp);
    const serverReceivedAt = new Date();
    const payloadHash = crypto.createHmac('sha256', identitySecret)
      .update(eventType + '|' + providerEventId + '|' + messageText, 'utf8').digest('hex');

    try {
      const [tenant] = await db.select({ id: tenants.id, tenantType: tenants.tenantType, status: tenants.status })
        .from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      if (!tenant || tenant.tenantType !== 'partner' || tenant.status !== 'active') {
        return res.status(503).json({ ok: false, error: 'Configured partner tenant is not active.' });
      }

      const parsedList = parseMsraEnquiryBatch(messageText);
      if (parsedList.length > 100) return res.status(413).json({ ok: false, error: 'A single WhatsApp event may contain at most 100 lead rows.' });
      if (shouldIgnoreTimelinesAiMessage(fromMe, parsedList.length)) return res.status(200).json({ ok: true, ignored: 'outbound_echo' });
      const outcome = await db.transaction(async (tx) => {
        const [event] = await tx.insert(tenantProviderEvents).values({
          id: crypto.randomUUID(), tenantId, provider: 'timelinesai', providerEventId, eventType,
          chatId, whatsappAccountId: accountFromEvent || expectedAccountId, providerOccurredAt,
          receivedAt: serverReceivedAt, payloadHash, status: parsedList.length ? 'processed' : 'ignored_unparseable',
        }).onConflictDoNothing({
          target: [tenantProviderEvents.provider, tenantProviderEvents.providerEventId],
        }).returning({ id: tenantProviderEvents.id });

        if (!event) return { duplicate: true, eventId: null, ingestedCount: 0, deduplicatedCount: 0 };

        const leadValues = parsedList.map((item) => {
          const identity = createTenantLeadIdentityHashes(item, identitySecret);
          const hasPhone = Boolean(normalizePhoneForMatch(item.rawPhone));
          const hasEmail = Boolean(normalizeEmailForMatch(item.rawEmail));
          const hasContact = hasPhone || hasEmail;
          const phoneCountryMatch = !item.rawPhone.trim() || isPhoneCountryConsistent(item.rawPhone, item.country);
          const hasKnownCountry = item.country.trim().length > 0 && item.country.trim().toLowerCase() !== 'unknown';
          const hasCompleteDates = !item.missingFields.includes('Exact check-in & check-out dates');
          const qualified = hasContact && phoneCountryMatch && hasKnownCountry && hasCompleteDates &&
            item.resortName !== 'Maldives Resort' && item.villaType !== 'Villa Category Pending';
          const validationMissingFields = [...item.missingFields];
          if (item.rawPhone.trim() && !phoneCountryMatch) validationMissingFields.unshift('Verify phone country code matches stated country');
          const leadId = crypto.randomUUID();
          const encryptedContact = encryptLeadContact(
            { phone: item.rawPhone, email: item.rawEmail }, contactEncryption!.keyring,
            contactEncryption!.activeKeyId, `${tenantId}:${leadId}`,
          );
          return {
            id: leadId, tenantId, source: 'timelinesai_whatsapp', dedupeKey: identity.dedupeKey,
            contactHash: identity.contactHash, ...encryptedContact, maskedPhone: item.maskedPhone || null,
            maskedEmail: item.maskedEmail || null, country: item.country || null,
            sourceEventId: event.id, providerReceivedAt: providerOccurredAt,
            resortCode: item.resortCode, resortName: item.resortName, villaType: item.villaType,
            checkIn: item.checkIn, checkOut: item.checkOut, missingFieldsJson: JSON.stringify(validationMissingFields),
            qualified, receivedAt: serverReceivedAt,
          };
        });
        const insertedRows = leadValues.length ? await tx.insert(tenantLeads).values(leadValues)
          .onConflictDoNothing({ target: [tenantLeads.tenantId, tenantLeads.dedupeKey] })
          .returning({ id: tenantLeads.id }) : [];
        const ingestedCount = insertedRows.length;
        const deduplicatedCount = parsedList.length - ingestedCount;

        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId, actorEmail: 'timelinesai-webhook',
          action: 'whatsapp.provider_event_received', targetType: 'tenant_provider_event', targetId: event.id,
          detailsJson: JSON.stringify({ eventType, chatId, providerEventId, payloadHash, ingestedCount, deduplicatedCount }),
        });
        return { duplicate: false, eventId: event.id, ingestedCount, deduplicatedCount };
      });

      return res.status(200).json({ ok: true, ...outcome, serverReceivedAt: serverReceivedAt.toISOString() });
    } catch (error) {
      console.error('TimelinesAI webhook intake failed:', error);
      return res.status(503).json({ ok: false, error: 'WhatsApp event could not be persisted; provider may retry.' });
    }
  });
}
