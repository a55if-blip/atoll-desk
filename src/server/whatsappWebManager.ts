import crypto from 'crypto';
import pino from 'pino';
import QRCode from 'qrcode';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
  type ConnectionState,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';

import {
  assertWhatsAppOpenPgpSessionStoreReady,
  isWhatsAppOpenPgpSessionStoreConfigured,
} from './whatsappSecurityPolicy.ts';
import {
  clearWhatsAppEncryptedSessionState,
  createOpenPgpWhatsAppAuthState,
} from './whatsappEncryptedAuthState.ts';

export type WaWebSessionStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'error';

export interface LiveWhatsAppChatSummary {
  chatKey: string;
  title: string;
  maskedRef: string;
  isGroup: boolean;
  unreadCount: number;
  messageCount: number;
  lastTimestamp: number;
  lastMessagePreview: string;
  isMsraEnquiriesGroup: boolean;
}

export interface LiveWhatsAppMessageItem {
  id: string;
  chatKey: string;
  senderLabel: string;
  fromMe: boolean;
  timestamp: number;
  text: string;
  isMsraEnquiryLike: boolean;
}

export interface WaWebStatusSnapshot {
  status: WaWebSessionStatus;
  qrDataUrl: string | null;
  qrGeneratedAt: string | null;
  qrSequence: number;
  linkedAccount: {
    maskedPhone: string;
    displayName: string;
    connectedAt: string;
  } | null;
  lastError: string | null;
  syncStats: {
    chatsCount: number;
    groupsCount: number;
    directChatsCount: number;
    messagesCount: number;
    historySynced: boolean;
    lastSyncAt: string | null;
  };
  guards: {
    readOnlySync: true;
    human_approved_to_send: false;
    raw_contact_persisted: false;
    qr_persisted_to_db: false;
    openPgpSessionStoreReady: boolean;
  };
}

interface InternalChatRecord {
  jid: string;
  chatKey: string;
  title: string;
  maskedRef: string;
  isGroup: boolean;
  unreadCount: number;
  lastTimestamp: number;
  lastMessagePreview: string;
}

const MAX_CHATS = 600;
const MAX_MESSAGES_PER_CHAT = 100;

function hashJidToKey(jid: string): string {
  const digest = crypto.createHash('sha256').update(jid).digest('hex').slice(0, 16);
  return `wa_${digest}`;
}

function maskJidPhone(jid: string): string {
  if (isJidGroup(jid)) return 'GROUP';
  const userPart = jid.split('@')[0] || '';
  const digits = userPart.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `******${digits.slice(-4)}`;
  }
  return '******0000';
}

function isIgnoredJid(jid?: string | null): boolean {
  if (!jid) return true;
  if (isJidStatusBroadcast(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)) {
    return true;
  }
  return false;
}

function normalizeTimestamp(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
  }
  if (raw && typeof raw === 'object' && 'toNumber' in raw && typeof (raw as any).toNumber === 'function') {
    const num = (raw as any).toNumber();
    return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    const num = Number(raw);
    return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
  }
  return Math.floor(Date.now() / 1000);
}

function extractMessageText(message: WAMessage['message'] | null | undefined): string {
  if (!message) return '';
  const unwrapped =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.documentWithCaptionMessage?.message ||
    message;

  if (!unwrapped) return '';
  if (typeof unwrapped.conversation === 'string' && unwrapped.conversation.trim()) {
    return unwrapped.conversation.trim();
  }
  if (unwrapped.extendedTextMessage?.text) {
    return unwrapped.extendedTextMessage.text.trim();
  }
  if (unwrapped.imageMessage?.caption) {
    return `[Photo] ${unwrapped.imageMessage.caption.trim()}`;
  }
  if (unwrapped.videoMessage?.caption) {
    return `[Video] ${unwrapped.videoMessage.caption.trim()}`;
  }
  if (unwrapped.documentMessage?.caption) {
    return `[Document] ${unwrapped.documentMessage.caption.trim()}`;
  }
  if (unwrapped.documentMessage?.fileName) {
    return `[Document: ${unwrapped.documentMessage.fileName}]`;
  }
  if (unwrapped.imageMessage) return '[Photo]';
  if (unwrapped.videoMessage) return '[Video]';
  if (unwrapped.audioMessage) return '[Voice Note / Audio]';
  if (unwrapped.contactMessage?.displayName) {
    return `[Contact Card: ${unwrapped.contactMessage.displayName}]`;
  }
  if (unwrapped.locationMessage) return '[Shared Location]';
  return '';
}

function looksLikeMsraEnquiry(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('new rate enquiry') ||
    (lower.includes('check-in:') && lower.includes('check-out:')) ||
    (lower.includes('accommodation:') && lower.includes('adults:'))
  );
}

function isMsraGroupTitle(title: string): boolean {
  return title.toLowerCase().includes('msra');
}

class WhatsAppWebSessionManager {
  private sock: WASocket | null = null;
  private status: WaWebSessionStatus = 'disconnected';
  private qrDataUrl: string | null = null;
  private qrGeneratedAt: string | null = null;
  private qrSequence = 0;
  private linkedAccount: WaWebStatusSnapshot['linkedAccount'] = null;
  private lastError: string | null = null;
  private historySynced = false;
  private lastSyncAt: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isConnectingLock = false;
  private sessionPersistenceFailed = false;

  // Ephemeral in-memory stores (never persisted to Cloud SQL)
  private contactsByJid = new Map<string, string>();
  private chatsByKey = new Map<string, InternalChatRecord>();
  private keyByJid = new Map<string, string>();
  private messagesByKey = new Map<string, LiveWhatsAppMessageItem[]>();
  private pendingWaiters: Array<() => void> = [];

  private notifyWaiters() {
    const waiters = this.pendingWaiters.splice(0, this.pendingWaiters.length);
    for (const resolve of waiters) resolve();
  }

  private clearInMemoryStore() {
    this.contactsByJid.clear();
    this.chatsByKey.clear();
    this.keyByJid.clear();
    this.messagesByKey.clear();
    this.historySynced = false;
    this.lastSyncAt = null;
  }


  private resolveChatTitle(jid: string, explicitName?: string | null): string {
    const cleaned = (explicitName || '').trim();
    if (cleaned && cleaned !== jid) {
      return cleaned.slice(0, 120);
    }
    const cachedContact = this.contactsByJid.get(jid);
    if (cachedContact) return cachedContact;
    return isJidGroup(jid) ? `WhatsApp Group (${hashJidToKey(jid).slice(-4)})` : maskJidPhone(jid);
  }

  private upsertChatRecord(params: {
    jid: string;
    title?: string | null;
    unreadCount?: number | null;
    timestamp?: number | null;
    preview?: string | null;
  }): InternalChatRecord | null {
    if (isIgnoredJid(params.jid)) return null;
    const chatKey = this.keyByJid.get(params.jid) || hashJidToKey(params.jid);
    this.keyByJid.set(params.jid, chatKey);

    const existing = this.chatsByKey.get(chatKey);
    const isGroup = Boolean(isJidGroup(params.jid));
    const resolvedTitle =
      params.title && params.title.trim()
        ? params.title.trim().slice(0, 120)
        : existing?.title && !existing.title.startsWith('******')
        ? existing.title
        : this.resolveChatTitle(params.jid, params.title);

    const nextTimestamp = Math.max(
      existing?.lastTimestamp || 0,
      params.timestamp ? normalizeTimestamp(params.timestamp) : 0
    );

    const record: InternalChatRecord = {
      jid: params.jid,
      chatKey,
      title: resolvedTitle,
      maskedRef: maskJidPhone(params.jid),
      isGroup,
      unreadCount:
        typeof params.unreadCount === 'number' && params.unreadCount >= 0
          ? params.unreadCount
          : existing?.unreadCount || 0,
      lastTimestamp: nextTimestamp || Math.floor(Date.now() / 1000),
      lastMessagePreview:
        params.preview && params.preview.trim()
          ? params.preview.trim().slice(0, 220)
          : existing?.lastMessagePreview || 'Synced WhatsApp thread',
    };

    this.chatsByKey.set(chatKey, record);
    this.pruneChatsIfNeeded();
    this.lastSyncAt = new Date().toISOString();
    return record;
  }

  private pruneChatsIfNeeded() {
    if (this.chatsByKey.size <= MAX_CHATS) return;
    const sorted = Array.from(this.chatsByKey.values()).sort(
      (a, b) => b.lastTimestamp - a.lastTimestamp
    );
    const toRemove = sorted.slice(MAX_CHATS);
    for (const item of toRemove) {
      this.chatsByKey.delete(item.chatKey);
      this.keyByJid.delete(item.jid);
      this.messagesByKey.delete(item.chatKey);
    }
  }

  private recordMessage(msg: WAMessage) {
    const jid = msg.key?.remoteJid;
    if (isIgnoredJid(jid) || !jid) return;

    const text = extractMessageText(msg.message);
    if (!text) return;

    const ts = normalizeTimestamp(msg.messageTimestamp);
    const pushName = (msg.pushName || '').trim();
    const senderJid = msg.key?.participant || jid;
    if (pushName && !isJidGroup(senderJid) && !msg.key?.fromMe) {
      this.contactsByJid.set(senderJid, pushName.slice(0, 80));
    }

    const chat = this.upsertChatRecord({
      jid,
      title: !isJidGroup(jid) && pushName && !msg.key?.fromMe ? pushName : undefined,
      timestamp: ts,
      preview: text,
    });
    if (!chat) return;

    const msgId = msg.key?.id || `msg_${ts}_${crypto.randomBytes(3).toString('hex')}`;
    const list = this.messagesByKey.get(chat.chatKey) || [];
    if (list.some((item) => item.id === msgId)) return;

    const senderLabel = msg.key?.fromMe
      ? 'You (Linked Device)'
      : pushName || this.contactsByJid.get(senderJid) || maskJidPhone(senderJid);

    list.push({
      id: msgId,
      chatKey: chat.chatKey,
      senderLabel,
      fromMe: Boolean(msg.key?.fromMe),
      timestamp: ts,
      text: text.slice(0, 2000),
      isMsraEnquiryLike: looksLikeMsraEnquiry(text),
    });

    list.sort((a, b) => a.timestamp - b.timestamp);
    if (list.length > MAX_MESSAGES_PER_CHAT) {
      list.splice(0, list.length - MAX_MESSAGES_PER_CHAT);
    }
    this.messagesByKey.set(chat.chatKey, list);
  }

  private async fetchParticipatingGroupsSafe() {
    if (!this.sock || this.status !== 'connected') return;
    try {
      const groups = await this.sock.groupFetchAllParticipating();
      for (const [jid, meta] of Object.entries(groups || {})) {
        if (isIgnoredJid(jid)) continue;
        this.upsertChatRecord({
          jid,
          title: meta.subject || undefined,
          timestamp: meta.creation || undefined,
        });
      }
      this.lastSyncAt = new Date().toISOString();
    } catch {
      // Non-fatal; groups also arrive through messaging-history.set and groups.upsert
    }
  }

  async startSession(options?: { reset?: boolean }): Promise<WaWebStatusSnapshot> {
    // Fail closed until the OpenPGP-protected credential store is implemented and tested.
    assertWhatsAppOpenPgpSessionStoreReady();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (options?.reset) {
      await this.disconnect({ logout: false, keepStatus: false });
      await clearWhatsAppEncryptedSessionState();
      this.clearInMemoryStore();
    }

    if (this.status === 'connected' && this.sock && !options?.reset) {
      return this.getStatus();
    }

    if (this.status === 'qr_ready' && this.qrDataUrl && this.sock && !options?.reset) {
      return this.getStatus();
    }

    if (!this.isConnectingLock) {
      void this.openSocketInternal();
    }

    // Wait briefly (up to 9s) for the initial QR code or immediate session restore
    if (this.status !== 'qr_ready' && this.status !== 'connected') {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          this.pendingWaiters = this.pendingWaiters.filter((w) => w !== done);
          resolve();
        }, 9000);
        const done = () => {
          clearTimeout(timeout);
          resolve();
        };
        this.pendingWaiters.push(done);
      });
    }

    return this.getStatus();
  }

  private handleSessionPersistenceFailure(error: unknown) {
    this.sessionPersistenceFailed = true;
    this.status = 'error';
    this.lastError =
      'WhatsApp OpenPGP session persistence failed. The connection was closed to avoid unsaved credentials.';
    this.reconnectAttempts = 3;
    this.notifyWaiters();
    try {
      this.sock?.end(error instanceof Error ? error : new Error('Encrypted session persistence failed.'));
    } catch {
      // The socket may already be closed; persistence remains fail-closed.
    }
  }

  private async openSocketInternal() {
    // Defense in depth: no code path may initialize Baileys with plaintext auth files.
    assertWhatsAppOpenPgpSessionStoreReady();
    if (this.isConnectingLock) return;
    this.isConnectingLock = true;
    this.sessionPersistenceFailed = false;
    this.status = 'connecting';
    this.lastError = null;

    try {
      const { state, saveCreds } = await createOpenPgpWhatsAppAuthState({
        onPersistenceError: (error) => this.handleSessionPersistenceFailure(error),
      });

      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        version = undefined;
      }

      if (this.sock) {
        try {
          this.sock.ev.removeAllListeners('connection.update');
          this.sock.ev.removeAllListeners('creds.update');
          this.sock.end(undefined);
        } catch {
          // Ignore teardown errors on stale socket
        }
        this.sock = null;
      }

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: pino({ level: 'silent' }) as any,
        browser: Browsers.macOS('Atoll Desk'),
        syncFullHistory: true,
        markOnlineOnConnect: false,
        printQRInTerminal: false,
        connectTimeoutMs: 30_000,
        defaultQueryTimeoutMs: 25_000,
        generateHighQualityLinkPreview: false,
      });

      this.sock = sock;
      if (this.sessionPersistenceFailed) {
        sock.end(new Error('WhatsApp OpenPGP session persistence failed.'));
        return;
      }

      sock.ev.on('creds.update', async () => {
        try {
          await saveCreds();
        } catch (error) {
          this.handleSessionPersistenceFailure(error);
        }
      });

      sock.ev.on('contacts.upsert', (contacts) => {
        for (const c of contacts || []) {
          const name = (c.name || c.notify || c.verifiedName || '').trim();
          if (c.id && name) {
            this.contactsByJid.set(c.id, name.slice(0, 80));
            const existingKey = this.keyByJid.get(c.id);
            if (existingKey) {
              const chat = this.chatsByKey.get(existingKey);
              if (chat && !chat.isGroup && chat.title.startsWith('******')) {
                chat.title = name.slice(0, 120);
              }
            }
          }
        }
      });

      sock.ev.on('contacts.update', (updates) => {
        for (const c of updates || []) {
          const name = (c.name || c.notify || c.verifiedName || '').trim();
          if (c.id && name) {
            this.contactsByJid.set(c.id, name.slice(0, 80));
          }
        }
      });

      sock.ev.on('chats.upsert', (chats) => {
        for (const c of chats || []) {
          if (!c.id) continue;
          this.upsertChatRecord({
            jid: c.id,
            title: c.name || undefined,
            unreadCount: typeof c.unreadCount === 'number' ? c.unreadCount : undefined,
            timestamp: c.conversationTimestamp ? normalizeTimestamp(c.conversationTimestamp) : undefined,
          });
        }
      });

      sock.ev.on('chats.update', (updates) => {
        for (const c of updates || []) {
          if (!c.id) continue;
          this.upsertChatRecord({
            jid: c.id,
            title: c.name || undefined,
            unreadCount: typeof c.unreadCount === 'number' ? c.unreadCount : undefined,
            timestamp: c.conversationTimestamp ? normalizeTimestamp(c.conversationTimestamp) : undefined,
          });
        }
      });

      sock.ev.on('groups.upsert', (groups) => {
        for (const g of groups || []) {
          if (!g.id) continue;
          this.upsertChatRecord({
            jid: g.id,
            title: g.subject || undefined,
            timestamp: g.creation || undefined,
          });
        }
      });

      sock.ev.on('groups.update', (updates) => {
        for (const g of updates || []) {
          if (!g.id) continue;
          this.upsertChatRecord({
            jid: g.id,
            title: g.subject || undefined,
          });
        }
      });

      sock.ev.on('messaging-history.set', ({ chats, contacts, messages }) => {
        for (const c of contacts || []) {
          const name = (c.name || c.notify || c.verifiedName || '').trim();
          if (c.id && name) {
            this.contactsByJid.set(c.id, name.slice(0, 80));
          }
        }
        for (const c of chats || []) {
          if (!c.id) continue;
          this.upsertChatRecord({
            jid: c.id,
            title: c.name || undefined,
            unreadCount: typeof c.unreadCount === 'number' ? c.unreadCount : undefined,
            timestamp: c.conversationTimestamp ? normalizeTimestamp(c.conversationTimestamp) : undefined,
          });
        }
        for (const m of messages || []) {
          this.recordMessage(m);
        }
        this.historySynced = true;
        this.lastSyncAt = new Date().toISOString();
      });

      sock.ev.on('messages.upsert', ({ messages }) => {
        for (const m of messages || []) {
          this.recordMessage(m);
        }
      });

      sock.ev.on('connection.update', async (update: Partial<ConnectionState>) => {
        if (this.sessionPersistenceFailed) {
          this.status = 'error';
          this.notifyWaiters();
          return;
        }
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const dataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              errorCorrectionLevel: 'M',
              color: { dark: '#0f172a', light: '#ffffff' },
            });
            this.qrDataUrl = dataUrl;
            this.qrGeneratedAt = new Date().toISOString();
            this.qrSequence += 1;
            this.status = 'qr_ready';
            this.lastError = null;
            this.notifyWaiters();
          } catch {
            this.lastError = 'Failed to render WhatsApp Web QR code image.';
          }
        }

        if (connection === 'open') {
          this.qrDataUrl = null;
          this.qrGeneratedAt = null;
          this.status = 'connected';
          this.lastError = null;
          this.reconnectAttempts = 0;

          const meJid = sock.user?.id || '';
          this.linkedAccount = {
            maskedPhone: maskJidPhone(meJid),
            displayName: (sock.user?.name || 'Linked WhatsApp Device').slice(0, 80),
            connectedAt: new Date().toISOString(),
          };
          this.notifyWaiters();
          void this.fetchParticipatingGroupsSafe();
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
          const isLoggedOut =
            statusCode === DisconnectReason.loggedOut ||
            statusCode === DisconnectReason.badSession ||
            statusCode === 401;
          const isRestartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;

          this.qrDataUrl = null;
          this.sock = null;

          if (isRestartRequired) {
            // Normal WhatsApp Multi-Device handshake restart right after scanning QR
            this.status = 'connecting';
            this.reconnectTimer = setTimeout(() => {
              void this.openSocketInternal();
            }, 600);
            return;
          }

          if (isLoggedOut) {
            let sessionClearFailed = false;
            try {
              await clearWhatsAppEncryptedSessionState();
            } catch {
              sessionClearFailed = true;
            }
            this.clearInMemoryStore();
            this.linkedAccount = null;
            this.status = 'disconnected';
            this.lastError = sessionClearFailed
              ? 'WhatsApp logged out, but the encrypted session record could not be cleared.'
              : 'WhatsApp session was logged out or expired. Generate a fresh QR code to pair again.';
            this.notifyWaiters();
            return;
          }

          if (this.reconnectAttempts < 3 && this.linkedAccount) {
            this.reconnectAttempts += 1;
            this.status = 'connecting';
            this.reconnectTimer = setTimeout(() => {
              void this.openSocketInternal();
            }, 1500 * this.reconnectAttempts);
            return;
          }

          this.status = 'disconnected';
          this.lastError =
            statusCode === DisconnectReason.timedOut || statusCode === 408
              ? 'QR scan window timed out before pairing. Click "Generate New QR Code" to try again.'
              : 'WhatsApp Web connection closed. Click "Generate WhatsApp Web QR Code" to reconnect.';
          this.notifyWaiters();
        }
      });
    } catch (err: any) {
      this.status = 'error';
      this.lastError =
        typeof err?.message === 'string' && err.message.trim()
          ? err.message.trim()
          : 'Unable to initialize WhatsApp Web session.';
      this.notifyWaiters();
    } finally {
      this.isConnectingLock = false;
    }
  }

  async refreshGroups(): Promise<WaWebStatusSnapshot> {
    await this.fetchParticipatingGroupsSafe();
    return this.getStatus();
  }

  async disconnect(options?: { logout?: boolean; keepStatus?: boolean }): Promise<WaWebStatusSnapshot> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const activeSock = this.sock;
    this.sock = null;
    if (activeSock) {
      try {
        activeSock.ev.removeAllListeners('connection.update');
        if (options?.logout) {
          await activeSock.logout();
        } else {
          activeSock.end(undefined);
        }
      } catch {
        // Ignore teardown errors
      }
    }
    if (options?.logout) {
      try {
        await clearWhatsAppEncryptedSessionState();
      } catch {
        this.lastError = 'WhatsApp disconnected, but the encrypted session record could not be cleared.';
      }
    }
    this.clearInMemoryStore();
    this.qrDataUrl = null;
    this.qrGeneratedAt = null;
    this.linkedAccount = null;
    this.reconnectAttempts = 0;
    if (!options?.keepStatus) {
      this.status = 'disconnected';
      this.lastError = null;
    }
    return this.getStatus();
  }

  getStatus(): WaWebStatusSnapshot {
    const chats = Array.from(this.chatsByKey.values());
    let groupsCount = 0;
    let directChatsCount = 0;
    for (const c of chats) {
      if (c.isGroup) groupsCount += 1;
      else directChatsCount += 1;
    }
    let messagesCount = 0;
    for (const list of this.messagesByKey.values()) {
      messagesCount += list.length;
    }

    return {
      status: this.status,
      qrDataUrl: this.qrDataUrl,
      qrGeneratedAt: this.qrGeneratedAt,
      qrSequence: this.qrSequence,
      linkedAccount: this.linkedAccount,
      lastError: this.lastError,
      syncStats: {
        chatsCount: chats.length,
        groupsCount,
        directChatsCount,
        messagesCount,
        historySynced: this.historySynced,
        lastSyncAt: this.lastSyncAt,
      },
      guards: {
        readOnlySync: true,
        human_approved_to_send: false,
        raw_contact_persisted: false,
        qr_persisted_to_db: false,
        openPgpSessionStoreReady: isWhatsAppOpenPgpSessionStoreConfigured(),
      },
    };
  }

  listChats(options?: {
    query?: string;
    filter?: 'all' | 'groups' | 'direct';
    limit?: number;
  }): LiveWhatsAppChatSummary[] {
    const query = (options?.query || '').trim().toLowerCase();
    const filter = options?.filter || 'all';
    const limit = Math.min(Math.max(options?.limit ?? 150, 1), MAX_CHATS);

    const summaries: LiveWhatsAppChatSummary[] = [];
    for (const c of this.chatsByKey.values()) {
      if (filter === 'groups' && !c.isGroup) continue;
      if (filter === 'direct' && c.isGroup) continue;
      if (
        query &&
        !c.title.toLowerCase().includes(query) &&
        !c.lastMessagePreview.toLowerCase().includes(query) &&
        !c.maskedRef.toLowerCase().includes(query)
      ) {
        continue;
      }
      const msgs = this.messagesByKey.get(c.chatKey) || [];
      summaries.push({
        chatKey: c.chatKey,
        title: c.title,
        maskedRef: c.maskedRef,
        isGroup: c.isGroup,
        unreadCount: c.unreadCount,
        messageCount: msgs.length,
        lastTimestamp: c.lastTimestamp,
        lastMessagePreview: c.lastMessagePreview,
        isMsraEnquiriesGroup: c.isGroup && isMsraGroupTitle(c.title),
      });
    }

    // Prioritize MSRA Enquiries group first, then most recent activity
    summaries.sort((a, b) => {
      if (a.isMsraEnquiriesGroup !== b.isMsraEnquiriesGroup) {
        return a.isMsraEnquiriesGroup ? -1 : 1;
      }
      return b.lastTimestamp - a.lastTimestamp;
    });

    return summaries.slice(0, limit);
  }

  getChatByKey(chatKey: string): LiveWhatsAppChatSummary | null {
    const c = this.chatsByKey.get(chatKey);
    if (!c) return null;
    const msgs = this.messagesByKey.get(c.chatKey) || [];
    return {
      chatKey: c.chatKey,
      title: c.title,
      maskedRef: c.maskedRef,
      isGroup: c.isGroup,
      unreadCount: c.unreadCount,
      messageCount: msgs.length,
      lastTimestamp: c.lastTimestamp,
      lastMessagePreview: c.lastMessagePreview,
      isMsraEnquiriesGroup: c.isGroup && isMsraGroupTitle(c.title),
    };
  }

  getChatMessages(chatKey: string): LiveWhatsAppMessageItem[] {
    const list = this.messagesByKey.get(chatKey) || [];
    return [...list].sort((a, b) => b.timestamp - a.timestamp);
  }
}

export const whatsappWebManager = new WhatsAppWebSessionManager();
