import { Type, type Static } from '@sinclair/typebox';

export const WechatLoginInputSchema = Type.Object({
  code: Type.String({ minLength: 1, maxLength: 128 })
}, { additionalProperties: false });

export const UserProfileSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  nickname: Type.Union([Type.String(), Type.Null()]),
  avatarUrl: Type.Union([Type.String(), Type.Null()])
}, { additionalProperties: false });

export const WechatLoginResponseDataSchema = Type.Object({
  token: Type.String({ minLength: 1 }),
  expiresAt: Type.String(),
  user: UserProfileSchema
}, { additionalProperties: false });

export type WechatLoginInput = Static<typeof WechatLoginInputSchema>;
export type UserProfile = Static<typeof UserProfileSchema>;
export type WechatLoginResponseData = Static<typeof WechatLoginResponseDataSchema>;

