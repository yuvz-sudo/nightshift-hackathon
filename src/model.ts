import { agent, createOllamaChatProvider, createOmega, createProviderFromModel, type ModelProvider, type OmegaApp, type OmegaStructuredOutputSpec } from '@future-agi/omega-core';
import { withoutTrailingSlashes } from './text.ts';

/** Ends an answer that never stops. */
const MODEL_TIMEOUT_MS = 10 * 60 * 1000;

/** Ollama cuts longer input without an error, and its own default can be far smaller. */
export const OLLAMA_CONTEXT_TOKENS = 32_768;

export interface ModelConfig {
  /** An Omega model string such as `ollama:qwen3-coder:latest`: the vendor is what comes before the first colon. */
  readonly model: string;
  /** Where Omega reads the vendor's settings from, such as `OLLAMA_HOST`. */
  readonly env: Record<string, string | undefined>;
}

function createProvider({ model, env }: ModelConfig): ModelProvider {
  if (!model.startsWith('ollama:')) return createProviderFromModel(model, { env, totalTimeoutMs: MODEL_TIMEOUT_MS });
  // Built directly, because `createProviderFromModel` has no option for the context size.
  const host = env.OLLAMA_HOST?.trim() || 'http://localhost:11434';
  const apiKey = env.OLLAMA_API_KEY?.trim();
  return createOllamaChatProvider({
    id: model,
    model: model.slice('ollama:'.length),
    baseUrl: withoutTrailingSlashes(host.includes('://') ? host : `http://${host}`),
    ...(apiKey ? { apiKey } : {}),
    numCtx: OLLAMA_CONTEXT_TOKENS,
    nativeStructuredOutput: true,
    totalTimeoutMs: MODEL_TIMEOUT_MS,
  });
}

/** One Omega agent without tools that answers in the given structure. */
export function createAgentApp<T>(name: string, instructions: string, output: OmegaStructuredOutputSpec<T>, config: ModelConfig): OmegaApp {
  const { model } = config;
  const provider = createProvider(config);
  return createOmega({ agents: [agent({ name, model, temperature: 0, instructions, output })], providers: [provider] });
}
