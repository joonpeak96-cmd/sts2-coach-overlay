export interface OllamaStatusResult {
  provider?: string;
  available: boolean;
  baseUrl: string;
  models: string[];
  visionModel: string;
  chatModel: string;
  customModelReady?: boolean;
  customModelName?: string;
  error: string | null;
}

export interface LocalRuntimeDiscovery {
  nativeOcrAvailable: boolean;
  recommendedScreenMode: 'fast-ocr' | 'ollama';
  runtimes: {
    ollama: OllamaStatusResult;
    'llama-cpp': OllamaStatusResult;
    'lm-studio': OllamaStatusResult;
  };
}

export function pickDefaultModels(models?: Array<string | { name?: string; id?: string }>): {
  visionModel: string;
  chatModel: string;
  customModelReady: boolean;
  customModelName: string;
  models: string[];
};

export function getProviderStatus(provider?: string, baseUrl?: string): Promise<OllamaStatusResult>;
export function getOllamaStatus(baseUrl?: string): Promise<OllamaStatusResult>;
export function detectAllLocalRuntimes(customUrls?: Record<string, string>): Promise<LocalRuntimeDiscovery>;
export function startOllamaServer(baseUrl?: string): Promise<OllamaStatusResult>;
export function warmupOllamaModel(baseUrl?: string): Promise<boolean>;
export function createCustomSts2Model(options?: {
  baseModel?: string;
  numThread?: number;
  baseUrl?: string;
}): Promise<OllamaStatusResult>;
export function askSts2Decision(options: {
  ragPrompt: string;
  provider?: string;
  model?: string;
  baseUrl?: string;
}): Promise<{
  provider: string;
  model: string;
  latencyMs: number;
  rawContent: string;
}>;
