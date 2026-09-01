import type { LLMProvider } from '../../providers/llm/index.js';
import {
  AdjustIntentSchema,
  buildAdjustIntentPrompt,
  type AdjustIntent,
  type AdjustIntentPromptContext
} from './prompts/adjust-intent.prompt.js';

export { type AdjustIntent, type AdjustIntentAction } from './prompts/adjust-intent.prompt.js';

export async function classifyAdjustIntent(
  llmProvider: LLMProvider,
  context: AdjustIntentPromptContext
): Promise<AdjustIntent> {
  const { systemPrompt, userPrompt } = buildAdjustIntentPrompt(context);

  try {
    const response = await llmProvider.generateStructured<AdjustIntent>({
      operation: 'parse_requirements',
      systemPrompt,
      userPrompt,
      schema: AdjustIntentSchema,
      schemaName: 'adjust_intent',
      temperature: 0.1
    });

    return response.data;
  } catch {
    // Basic heuristic fallback if LLM classification fails
    const text = context.userInstruction;
    if (text.includes('换') || text.includes('替') || text.includes('不要')) {
      return {
        action: 'replace_item',
        targetDayIndex: context.defaultDayIndex ?? 1,
        targetItemNameOrId: null,
        modifiedRequirements: text
      };
    }
    return {
      action: 'regenerate_day',
      targetDayIndex: context.defaultDayIndex ?? 1,
      modifiedRequirements: text
    };
  }
}

