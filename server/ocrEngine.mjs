// Ultra-fast Native Windows OCR Screen Reader (Windows.Media.Ocr.OcrEngine).
// Runs in ~200-450ms on CPU with 0 VRAM, 0 external downloads, and zero game stutter.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WINRT_OCR_SCRIPT = `
param([Parameter(Mandatory=$true)][string]$ImagePath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRT($winRtTask, $resultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($winRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {
  throw 'Windows OCR engine is unavailable for current language profile.'
}

$file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
$stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  try {
    $result = Await-WinRT ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $lines = @()
    foreach ($line in $result.Lines) {
      # Split merged horizontal card titles whenever there is a wide X-gap between consecutive words
      $segments = @()
      $curWords = @()
      $prevRight = $null
      foreach ($w in $line.Words) {
        $r = $w.BoundingRect
        if ($null -ne $prevRight -and ($r.X - $prevRight) -gt ([Math]::Max(18.0, $r.Height * 0.9))) {
          if ($curWords.Count -gt 0) { $segments += ,@($curWords) }
          $curWords = @()
        }
        $curWords += $w
        $prevRight = $r.X + $r.Width
      }
      if ($curWords.Count -gt 0) { $segments += ,@($curWords) }

      foreach ($seg in $segments) {
        $minX = [double]::PositiveInfinity
        $minY = [double]::PositiveInfinity
        $maxX = 0.0
        $maxY = 0.0
        $segText = ($seg | ForEach-Object { $_.Text }) -join ' '
        foreach ($w in $seg) {
          $r = $w.BoundingRect
          if ($r.X -lt $minX) { $minX = $r.X }
          if ($r.Y -lt $minY) { $minY = $r.Y }
          if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
          if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
        }
        if ([double]::IsInfinity($minX)) { $minX = 0; $minY = 0 }
        $lines += [PSCustomObject]@{
          text = $segText
          x = [Math]::Round($minX)
          y = [Math]::Round($minY)
          w = [Math]::Round([Math]::Max(0, $maxX - $minX))
          h = [Math]::Round([Math]::Max(0, $maxY - $minY))
        }
      }
    }
    $payload = [PSCustomObject]@{
      text = $result.Text
      width = $bitmap.PixelWidth
      height = $bitmap.PixelHeight
      lines = $lines
    }
    $payload | ConvertTo-Json -Depth 4 -Compress
  } finally {
    $bitmap.Dispose()
  }
} finally {
  $stream.Dispose()
}
`;

let cachedScriptPath = null;

function ensureOcrScriptFile() {
  if (cachedScriptPath && fs.existsSync(cachedScriptPath)) {
    return cachedScriptPath;
  }
  const scriptPath = path.join(os.tmpdir(), 'spire-coach-winrt-ocr.ps1');
  fs.writeFileSync(scriptPath, WINRT_OCR_SCRIPT, 'utf8');
  cachedScriptPath = scriptPath;
  return scriptPath;
}

export function isNativeOcrSupported(platform = process.platform) {
  return platform === 'win32';
}

/**
 * Runs Windows built-in WinRT OCR on a base64 JPEG/PNG screenshot.
 * Returns { engine, latencyMs, text, width, height, lines }.
 */
export async function runNativeOcrOnBase64(imageBase64) {
  if (process.platform !== 'win32') {
    throw new Error('Native Windows OCR is only available on Windows (use a local AI vision backend on macOS/Linux).');
  }
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new Error('Missing image data for OCR');
  }

  const startedAt = Date.now();
  const match = imageBase64.match(/^data:image\/(png|jpeg|jpg|webp);base64,/i);
  const ext = match && match[1].toLowerCase() === 'png' ? 'png' : 'jpg';
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

  const tmpImg = path.join(
    os.tmpdir(),
    `spire-coach-scan-${process.pid}-${Date.now()}.${ext}`,
  );
  const scriptPath = ensureOcrScriptFile();

  fs.writeFileSync(tmpImg, Buffer.from(cleanBase64, 'base64'));

  try {
    const stdout = await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, tmpImg],
        { timeout: 10000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
        (err, out, stderr) => {
          if (err) {
            reject(new Error(stderr?.trim() || err.message || 'Windows OCR failed'));
            return;
          }
          resolve(out);
        },
      );
    });

    const parsed = JSON.parse(String(stdout).trim() || '{}');
    const rawLines = Array.isArray(parsed.lines)
      ? parsed.lines
      : parsed.lines
        ? [parsed.lines]
        : [];

    return {
      engine: 'windows-winrt-ocr',
      latencyMs: Date.now() - startedAt,
      text: typeof parsed.text === 'string' ? parsed.text : '',
      width: Number(parsed.width) || 1280,
      height: Number(parsed.height) || 720,
      lines: rawLines.map((l) => ({
        text: String(l.text || ''),
        x: Number(l.x) || 0,
        y: Number(l.y) || 0,
        w: Number(l.w) || 0,
        h: Number(l.h) || 0,
      })),
    };
  } finally {
    try {
      if (fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg);
    } catch {
      // ignore temp cleanup failure
    }
  }
}
