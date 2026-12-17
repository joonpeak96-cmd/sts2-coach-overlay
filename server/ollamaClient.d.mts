export interface OllamaStatusResult {
  provider?: string;
  available: boolean;
  baseUrl: string;
  models: string[];
  visionModel: string;
  chatModel: string;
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
  models: string[];
};

export function getProviderStatus(provider?: string, baseUrl?: string): Promise<OllamaStatusResult>;
export function getOllamaStatus(baseUrl?: string): Promise<OllamaStatusResult>;
export function detectAllLocalRuntimes(customUrls?: Record<string, string>): Promise<LocalRuntimeDiscovery>;
export function startOllamaServer(baseUrl?: string): Promise<OllamaStatusResult>;
