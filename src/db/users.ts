import { db, isDatabaseConfigured, withTransientDbRetry } from './index.ts';
import { users } from './schema.ts';

interface InMemoryUser {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
  createdAt: Date;
}

const memoryUsers = new Map<string, InMemoryUser>();
let nextMemoryUserId = 1;

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null
) {
  if (!isDatabaseConfigured()) {
    const existing = memoryUsers.get(uid);
    if (existing) {
      existing.email = email;
      existing.displayName = displayName ?? null;
      existing.photoUrl = photoUrl ?? null;
      return existing;
    }
    const created: InMemoryUser = {
      id: nextMemoryUserId++,
      uid,
      email,
      displayName: displayName ?? null,
      photoUrl: photoUrl ?? null,
      createdAt: new Date(),
    };
    memoryUsers.set(uid, created);
    return created;
  }

  try {
    const result = await withTransientDbRetry(() =>
      db
        .insert(users)
        .values({
          uid,
          email,
          displayName: displayName ?? null,
          photoUrl: photoUrl ?? null,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email,
            displayName: displayName ?? null,
            photoUrl: photoUrl ?? null,
          },
        })
        .returning()
    );

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to synchronize user account.', { cause: error });
  }
}
