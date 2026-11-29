import { and, asc, desc, eq } from 'drizzle-orm';
import { db, isDatabaseConfigured, withTransientDbRetry } from './index.ts';
import { chatMessages, propertyMedia, propertyVideos } from './schema.ts';

interface InMemoryPropertyMedia {
  id: number;
  userId: number | null;
  propertyKey: string;
  propertyName: string;
  category: string;
  title: string;
  caption: string | null;
  imageUrl: string;
  source: string;
  isHero: boolean;
  createdAt: Date;
}

interface InMemoryPropertyVideo {
  id: number;
  userId: number | null;
  propertyKey: string;
  propertyName: string;
  prompt: string;
  aspectRatio: string;
  duration: string;
  sourceImageTitle: string | null;
  videoUrl: string;
  createdAt: Date;
}

interface InMemoryChatMessage {
  id: number;
  userId: number;
  sessionId: string;
  role: string;
  modelUsed: string;
  content: string;
  groundingSourcesJson: string | null;
  createdAt: Date;
}

const memoryMedia: InMemoryPropertyMedia[] = [];
const memoryVideos: InMemoryPropertyVideo[] = [];
const memoryChats: InMemoryChatMessage[] = [];
let nextMediaId = 1;
let nextVideoId = 1;
let nextChatId = 1;

export async function listPropertyMedia(propertyKey?: string) {
  if (!isDatabaseConfigured()) {
    const items = propertyKey
      ? memoryMedia.filter((m) => m.propertyKey === propertyKey)
      : [...memoryMedia];
    return items.sort(
      (a, b) => Number(b.isHero) - Number(a.isHero) || b.createdAt.getTime() - a.createdAt.getTime()
    );
  }
  try {
    return await withTransientDbRetry(async () => {
      if (propertyKey) {
        return await db
          .select()
          .from(propertyMedia)
          .where(eq(propertyMedia.propertyKey, propertyKey))
          .orderBy(desc(propertyMedia.isHero), desc(propertyMedia.createdAt));
      }
      return await db
        .select()
        .from(propertyMedia)
        .orderBy(desc(propertyMedia.isHero), desc(propertyMedia.createdAt));
    });
  } catch (error) {
    console.error('Database listPropertyMedia failed:', error);
    throw new Error('Unable to load property gallery items.', { cause: error });
  }
}

export async function insertPropertyMedia(payload: {
  userId: number | null;
  propertyKey: string;
  propertyName: string;
  category: string;
  title: string;
  caption?: string | null;
  imageUrl: string;
  source: string;
  isHero?: boolean;
}) {
  if (!isDatabaseConfigured()) {
    if (payload.isHero) {
      for (const item of memoryMedia) {
        if (item.propertyKey === payload.propertyKey) item.isHero = false;
      }
    }
    const created: InMemoryPropertyMedia = {
      id: nextMediaId++,
      userId: payload.userId,
      propertyKey: payload.propertyKey,
      propertyName: payload.propertyName,
      category: payload.category,
      title: payload.title,
      caption: payload.caption ?? null,
      imageUrl: payload.imageUrl,
      source: payload.source,
      isHero: Boolean(payload.isHero),
      createdAt: new Date(),
    };
    memoryMedia.push(created);
    return created;
  }
  try {
    if (payload.isHero) {
      await db
        .update(propertyMedia)
        .set({ isHero: false })
        .where(eq(propertyMedia.propertyKey, payload.propertyKey));
    }
    const result = await db
      .insert(propertyMedia)
      .values({
        userId: payload.userId,
        propertyKey: payload.propertyKey,
        propertyName: payload.propertyName,
        category: payload.category,
        title: payload.title,
        caption: payload.caption ?? null,
        imageUrl: payload.imageUrl,
        source: payload.source,
        isHero: Boolean(payload.isHero),
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database insertPropertyMedia failed:', error);
    throw new Error('Unable to save property media item.', { cause: error });
  }
}

export async function setHeroPropertyMedia(id: number, propertyKey: string) {
  if (!isDatabaseConfigured()) {
    let target: InMemoryPropertyMedia | null = null;
    for (const item of memoryMedia) {
      if (item.propertyKey === propertyKey) {
        item.isHero = item.id === id;
        if (item.id === id) target = item;
      }
    }
    return target;
  }
  try {
    await db
      .update(propertyMedia)
      .set({ isHero: false })
      .where(eq(propertyMedia.propertyKey, propertyKey));

    const updated = await db
      .update(propertyMedia)
      .set({ isHero: true })
      .where(
        and(eq(propertyMedia.id, id), eq(propertyMedia.propertyKey, propertyKey))
      )
      .returning();

    return updated[0] ?? null;
  } catch (error) {
    console.error('Database setHeroPropertyMedia failed:', error);
    throw new Error('Unable to update property hero image.', { cause: error });
  }
}

export async function deletePropertyMedia(id: number, userId: number) {
  if (!isDatabaseConfigured()) {
    const idx = memoryMedia.findIndex((m) => m.id === id && m.userId === userId);
    if (idx === -1) return null;
    const [removed] = memoryMedia.splice(idx, 1);
    return removed;
  }
  try {
    const deleted = await db
      .delete(propertyMedia)
      .where(and(eq(propertyMedia.id, id), eq(propertyMedia.userId, userId)))
      .returning();
    return deleted[0] ?? null;
  } catch (error) {
    console.error('Database deletePropertyMedia failed:', error);
    throw new Error('Unable to delete property media item.', { cause: error });
  }
}

export async function listPropertyVideos(propertyKey?: string) {
  if (!isDatabaseConfigured()) {
    const items = propertyKey
      ? memoryVideos.filter((v) => v.propertyKey === propertyKey)
      : [...memoryVideos];
    return items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
  try {
    return await withTransientDbRetry(async () => {
      if (propertyKey) {
        return await db
          .select()
          .from(propertyVideos)
          .where(eq(propertyVideos.propertyKey, propertyKey))
          .orderBy(desc(propertyVideos.createdAt));
      }
      return await db
        .select()
        .from(propertyVideos)
        .orderBy(desc(propertyVideos.createdAt));
    });
  } catch (error) {
    console.error('Database listPropertyVideos failed:', error);
    throw new Error('Unable to load property video library.', { cause: error });
  }
}

export async function insertPropertyVideo(payload: {
  userId: number | null;
  propertyKey: string;
  propertyName: string;
  prompt: string;
  aspectRatio: string;
  duration: string;
  sourceImageTitle?: string | null;
  videoUrl: string;
}) {
  if (!isDatabaseConfigured()) {
    const created: InMemoryPropertyVideo = {
      id: nextVideoId++,
      userId: payload.userId,
      propertyKey: payload.propertyKey,
      propertyName: payload.propertyName,
      prompt: payload.prompt,
      aspectRatio: payload.aspectRatio,
      duration: payload.duration,
      sourceImageTitle: payload.sourceImageTitle ?? null,
      videoUrl: payload.videoUrl,
      createdAt: new Date(),
    };
    memoryVideos.push(created);
    return created;
  }
  try {
    const result = await db
      .insert(propertyVideos)
      .values({
        userId: payload.userId,
        propertyKey: payload.propertyKey,
        propertyName: payload.propertyName,
        prompt: payload.prompt,
        aspectRatio: payload.aspectRatio,
        duration: payload.duration,
        sourceImageTitle: payload.sourceImageTitle ?? null,
        videoUrl: payload.videoUrl,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database insertPropertyVideo failed:', error);
    throw new Error('Unable to save generated property video.', { cause: error });
  }
}

export async function listChatMessages(userId: number, sessionId: string) {
  if (!isDatabaseConfigured()) {
    return memoryChats
      .filter((m) => m.userId === userId && m.sessionId === sessionId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
  try {
    return await withTransientDbRetry(() =>
      db
        .select()
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.userId, userId),
            eq(chatMessages.sessionId, sessionId)
          )
        )
        .orderBy(asc(chatMessages.createdAt))
    );
  } catch (error) {
    console.error('Database listChatMessages failed:', error);
    throw new Error('Unable to load chat history.', { cause: error });
  }
}

export async function insertChatMessage(payload: {
  userId: number;
  sessionId: string;
  role: 'user' | 'model';
  modelUsed: string;
  content: string;
  groundingSourcesJson?: string | null;
}) {
  if (!isDatabaseConfigured()) {
    const created: InMemoryChatMessage = {
      id: nextChatId++,
      userId: payload.userId,
      sessionId: payload.sessionId,
      role: payload.role,
      modelUsed: payload.modelUsed,
      content: payload.content,
      groundingSourcesJson: payload.groundingSourcesJson ?? null,
      createdAt: new Date(),
    };
    memoryChats.push(created);
    return created;
  }
  try {
    const result = await db
      .insert(chatMessages)
      .values({
        userId: payload.userId,
        sessionId: payload.sessionId,
        role: payload.role,
        modelUsed: payload.modelUsed,
        content: payload.content,
        groundingSourcesJson: payload.groundingSourcesJson ?? null,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database insertChatMessage failed:', error);
    throw new Error('Unable to save chat message.', { cause: error });
  }
}

export async function clearChatSession(userId: number, sessionId: string) {
  if (!isDatabaseConfigured()) {
    for (let i = memoryChats.length - 1; i >= 0; i--) {
      if (memoryChats[i].userId === userId && memoryChats[i].sessionId === sessionId) {
        memoryChats.splice(i, 1);
      }
    }
    return;
  }
  try {
    await db
      .delete(chatMessages)
      .where(
        and(
          eq(chatMessages.userId, userId),
          eq(chatMessages.sessionId, sessionId)
        )
      );
  } catch (error) {
    console.error('Database clearChatSession failed:', error);
    throw new Error('Unable to clear chat history.', { cause: error });
  }
}
