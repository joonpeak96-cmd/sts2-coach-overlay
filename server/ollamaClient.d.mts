export interface OllamaStatusResult {
  available: boolean;
  baseUrl: string;
  models: string[];
  visionModel: string;
  chatModel: string;
  error: string | null;
}

export function pickDefaultModels(models?: Array<string | { name?: string }>): {
  visionModel: string;
  chatModel: string;
  models: string[];
};

export function getOllamaStatus(baseUrl?: string): Promise<OllamaStatusResult>;
export function startOllamaServer(baseUrl?: string): Promise<OllamaStatusResult>;
