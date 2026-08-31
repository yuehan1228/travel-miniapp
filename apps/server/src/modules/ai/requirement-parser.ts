import {
  ParsedConstraintsSchema,
  type ParsedConstraints
} from '@travel-miniapp/schemas';
import type { LLMProvider } from '../../providers/llm/index.js';
import { buildRequirementParserPrompt } from './prompts/requirement.prompt.js';

export const EMPTY_PARSED_CONSTRAINTS: ParsedConstraints = {
  avoidCategories: [],
  dietaryRestrictions: [],
  preferredInterests: [],
  specialNotes: []
};

export async function parseRequirements(
  llmProvider: LLMProvider,
  additionalRequirements?: string | null
): Promise<ParsedConstraints> {
  if (!additionalRequirements || additionalRequirements.trim().length === 0) {
    // Rule: Zero LLM call when no additional requirements provided
    return { ...EMPTY_PARSED_CONSTRAINTS };
  }

  const sanitizedText = additionalRequirements.trim().slice(0, 500);
  const { systemPrompt, userPrompt } = buildRequirementParserPrompt(sanitizedText);

  try {
    const result = await llmProvider.generateStructured<ParsedConstraints>({
      operation: 'parse_requirements',
      systemPrompt,
      userPrompt,
      schema: ParsedConstraintsSchema,
      schemaName: 'parsed_constraints',
      temperature: 0.1
    });

    return {
      avoidCategories: result.data.avoidCategories ?? [],
      dietaryRestrictions: result.data.dietaryRestrictions ?? [],
      mobility: result.data.mobility,
      dailyStartTime: result.data.dailyStartTime,
      dailyEndTime: result.data.dailyEndTime,
      preferredInterests: result.data.preferredInterests ?? [],
      specialNotes: result.data.specialNotes ?? []
    };
  } catch {
    // Graceful fallback to empty constraints on LLM failure
    return { ...EMPTY_PARSED_CONSTRAINTS };
  }
}

