import { db, withTransientDbRetry } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null
) {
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
