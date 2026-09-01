import { Type, type Static } from '@sinclair/typebox';

export const SetFavoriteInputSchema = Type.Object({
  favorite: Type.Boolean()
}, { additionalProperties: false });

export const SetFavoriteResponseDataSchema = Type.Object({
  favorite: Type.Boolean()
}, { additionalProperties: false });

export type SetFavoriteInput = Static<typeof SetFavoriteInputSchema>;
export type SetFavoriteResponseData = Static<typeof SetFavoriteResponseDataSchema>;

