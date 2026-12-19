import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';
import { secureFetch } from './security/net';
import { cleanText } from './security/validate';

/**
 * Sends a meal photo to Claude and gets back the foods it sees, an estimated
 * portion for each, a search phrase for the USDA database, and Claude's own
 * per-100 g nutrient estimate (used when USDA has no good match).
 */

export const MODEL = 'claude-opus-5-5';

const Per100g = z.object({
  calories: z.number().describe('kcal per 100 g'),
  protein: z.number().describe('grams per 100 g'),
  carbs: z.number().describe('grams per 100 g'),
  fat: z.number().describe('grams per 100 g'),
  fiber: z.number().describe('grams per 100 g'),
  sugar: z.number().describe('grams per 100 g'),
  sodium: z.number().describe('milligrams per 100 g'),
});

const MealAnalysis = z.object({
  is_food: z.boolean().describe('false if the photo does not show food or drink'),
  title: z.string().describe('Short name for the whole meal, e.g. "Chicken burrito bowl"'),
  items: z.array(
    z.object({
      name: z.string().describe('Plain food name as a person would say it, e.g. "Grilled chicken breast"'),
      portion: z.string().describe('Portion in everyday words, e.g. "1 cup", "2 slices", "1 medium breast"'),
      grams: z.number().describe('Estimated edible weight of this item in grams'),
      usda_query: z
        .string()
        .describe('Short generic search phrase for USDA FoodData Central, e.g. "chicken breast roasted", "rice white cooked"'),
      confidence: z.enum(['low', 'medium', 'high']),
      per_100g: Per100g,
    }),
  ),
  notes: z.string().describe('One short sentence on anything uncertain, or an empty string'),
});

export type MealAnalysis = z.infer<typeof MealAnalysis>;

const SYSTEM = `You are a nutrition assistant inside a calorie tracking app. You look at a photo of a meal and list each distinct food or drink in it so the app can log calories and macros.

For each item:
- Estimate the edible weight in grams from visual cues (plate size, utensils, hands, packaging). Prefer realistic home or restaurant portions.
- Count sauces, dressings, oils, butter and drinks when they are visible or clearly implied, as separate items.
- Write a short generic USDA search phrase (food, then preparation), without brand names or quantities.
- Give your best per-100 g nutrient estimate for the item as prepared.
- Set confidence to low when the food or portion is hard to judge.

If the person adds a note, trust it over what you infer from the photo. If the photo shows a nutrition label, use the label's values. If the photo is not food, set is_food to false and return no items.`;

export class MissingApiKeyError extends Error {
  constructor() {
    super('Add your Anthropic API key in Settings to analyze photos.');
  }
}

export async function analyzeMealPhoto(opts: {
  apiKey: string;
  base64Jpeg: string;
  note?: string;
}): Promise<MealAnalysis> {
  if (!opts.apiKey) throw new MissingApiKeyError();

  // The key belongs to the app's own user and stays on their phone,
  // so calling the API from the device is acceptable here.
  const client = new Anthropic({
    apiKey: opts.apiKey,
    baseURL: 'https://api.anthropic.com',
    dangerouslyAllowBrowser: true,
    timeout: 90_000,
    fetch: (url, init) => secureFetch(url, { ...init, timeoutMs: 120_000 }),
  });

  const note = cleanText(opts.note ?? '', 500);
  const text = note
    ? `Log this meal. Note from me: ${note}`
    : 'Log this meal.';

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(MealAnalysis) },
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: opts.base64Jpeg } },
          { type: 'text', text },
        ],
      },
    ],
  });

  if (response.stop_reason === 'refusal') {
    throw new Error("Claude couldn't analyze this photo. Try another one.");
  }
  if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
    throw new Error('The analysis came back incomplete. Please try again.');
  }
  return response.parsed_output;
}

export function describeError(e: unknown): string {
  if (e instanceof MissingApiKeyError) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return 'Your Anthropic API key was rejected. Check it in Settings.';
  if (e instanceof Anthropic.PermissionDeniedError) return "Your Anthropic API key doesn't have access to this model.";
  if (e instanceof Anthropic.RateLimitError) return 'Too many requests right now. Wait a moment and try again.';
  if (e instanceof Anthropic.APIConnectionTimeoutError) return 'The request timed out. Check your connection and try again.';
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Anthropic. Check your internet connection.";
  if (e instanceof Anthropic.APIError) return `Anthropic error (${e.status ?? 'unknown'}): ${e.message}`;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}
