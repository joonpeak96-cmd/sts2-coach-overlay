export interface OcrLineBox {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NativeOcrResult {
  engine: string;
  latencyMs: number;
  text: string;
  width: number;
  height: number;
  lines: OcrLineBox[];
}

export function isNativeOcrSupported(platform?: string): boolean;
export function warmupNativeOcr(): Promise<boolean>;
export function shutdownOcrWorker(): void;
export function runNativeOcrOnBase64(imageBase64: string): Promise<NativeOcrResult>;
