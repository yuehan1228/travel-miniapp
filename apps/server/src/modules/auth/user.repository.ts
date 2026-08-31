import { eq, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client.js';
import { userPreferences, users, type User, type UserPreferences } from '../../db/schema/users.js';

export interface UpsertUserInput {
  openid: string;
  unionid?: string | null;
  nickname?: string | null;
  avatarUrl?: string | null;
  lastLoginAt?: Date;
}

export interface UpsertUserPreferencesInput {
  userId: string;
  preferences?: string[];
  pace?: string | null;
  transportPreference?: string | null;
  constraints?: Record<string, unknown>;
}

export async function findUserById(db: DatabaseClient, id: string): Promise<User | null> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1);

  return user ?? null;
}

export async function findUserByOpenid(db: DatabaseClient, openid: string): Promise<User | null> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.openid, openid))
    .limit(1);

  return user ?? null;
}

export async function upsertUserByOpenid(db: DatabaseClient, input: UpsertUserInput): Promise<User> {
  const now = new Date();
  const lastLoginAt = input.lastLoginAt ?? now;

  const [user] = await db
    .insert(users)
    .values({
      openid: input.openid,
      unionid: input.unionid ?? null,
      nickname: input.nickname ?? null,
      avatarUrl: input.avatarUrl ?? null,
      lastLoginAt,
      createdAt: now,
      updatedAt: now
    })
    .onConflictDoUpdate({
      target: users.openid,
      set: {
        unionid: input.unionid !== undefined ? input.unionid : sql`${users.unionid}`,
        nickname: input.nickname !== undefined ? input.nickname : sql`${users.nickname}`,
        avatarUrl: input.avatarUrl !== undefined ? input.avatarUrl : sql`${users.avatarUrl}`,
        lastLoginAt,
        updatedAt: now
      }
    })
    .returning();

  return user;
}

export async function findUserPreferencesByUserId(
  db: DatabaseClient,
  userId: string
): Promise<UserPreferences | null> {
  const [prefs] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  return prefs ?? null;
}

export async function upsertUserPreferences(
  db: DatabaseClient,
  input: UpsertUserPreferencesInput
): Promise<UserPreferences> {
  const now = new Date();

  const [prefs] = await db
    .insert(userPreferences)
    .values({
      userId: input.userId,
      preferences: input.preferences ?? [],
      pace: input.pace ?? null,
      transportPreference: input.transportPreference ?? null,
      constraints: input.constraints ?? {},
      updatedAt: now
    })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: {
        preferences: input.preferences !== undefined ? input.preferences : sql`${userPreferences.preferences}`,
        pace: input.pace !== undefined ? input.pace : sql`${userPreferences.pace}`,
        transportPreference:
          input.transportPreference !== undefined
            ? input.transportPreference
            : sql`${userPreferences.transportPreference}`,
        constraints:
          input.constraints !== undefined ? input.constraints : sql`${userPreferences.constraints}`,
        updatedAt: now
      }
    })
    .returning();

  return prefs;
}

export function createUserRepository(db: DatabaseClient) {
  return {
    findById: (id: string) => findUserById(db, id),
    findByOpenid: (openid: string) => findUserByOpenid(db, openid),
    upsertByOpenid: (input: UpsertUserInput) => upsertUserByOpenid(db, input),
    findPreferencesByUserId: (userId: string) => findUserPreferencesByUserId(db, userId),
    upsertPreferences: (input: UpsertUserPreferencesInput) => upsertUserPreferences(db, input)
  };
}

