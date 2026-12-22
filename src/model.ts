import { agent, createOmega, createProviderFromModel, type OmegaApp, type OmegaStructuredOutputSpec } from '@future-agi/omega-core';

/** Ends an answer that never stops. */
const MODEL_TIMEOUT_MS = 10 * 60 * 1000;

export interface ModelConfig {
  /** An Omega model string such as `ollama:qwen3-coder:latest`: the vendor is what comes before the first colon. */
  readonly model: string;
  /** Where Omega reads the vendor's settings from, such as `OLLAMA_HOST`. */
  readonly env: Record<string, string | undefined>;
}

/** One Omega agent without tools that answers in the given structure. */
export function createAgentApp<T>(name: string, instructions: string, output: OmegaStructuredOutputSpec<T>, { model, env }: ModelConfig): OmegaApp {
  const provider = createProviderFromModel(model, {
    env,
    totalTimeoutMs: MODEL_TIMEOUT_MS,
    // Off by default for Ollama only; the option is refused by some other vendors.
    ...(model.startsWith('ollama:') ? { nativeStructuredOutput: true } : {}),
  });
  return createOmega({ agents: [agent({ name, model, temperature: 0, instructions, output })], providers: [provider] });
}
