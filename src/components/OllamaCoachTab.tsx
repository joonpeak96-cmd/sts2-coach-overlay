import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  Cpu,
  Hammer,
  ImagePlus,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import type { DraftRecommendation } from '../engine/draftEngine';
import type {
  LocalAiProvider,
  LocalRuntimeDiscovery,
  OllamaScanReport,
  OllamaStatus,
  RunState,
  ScreenScanMode,
  Sts2DecisionReport,
  Sts2DecisionType,
} from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName } from '../utils/formatText';

interface OllamaCoachTabProps {
  run: RunState;
  codex: CodexIndex;
  draft: DraftRecommendation;
  scanMode: ScreenScanMode;
  onChangeScanMode: (mode: ScreenScanMode) => void;
  aiProvider: LocalAiProvider;
  onChangeAiProvider: (provider: LocalAiProvider) => void;
  customBaseUrl: string;
  onChangeCustomBaseUrl: (url: string) => void;
  runtimeDiscovery: LocalRuntimeDiscovery | null;
  ollamaStatus: OllamaStatus;
  visionModel: string;
  chatModel: string;
  onChangeVisionModel: (model: string) => void;
  onChangeChatModel: (model: string) => void;
  onRefreshStatus: () => void;
  onStartOllama: () => void;
  isStartingOllama: boolean;
  onBuildCustomModel: (baseModel: string) => void;
  isBuildingCustomModel: boolean;
  isDeciding: boolean;
  lastDecision: Sts2DecisionReport | null;
  onRequestDecision: (type: Sts2DecisionType) => void;
  isScanning: boolean;
  lastScan: OllamaScanReport | null;
  scanError: string | null;
  onScanScreen: () => void;
  onAnalyzeUploadedImage: (imageBase64: string, sourceName: string) => void;
  onAskCoach: (question: string) => Promise<void>;
  isAsking: boolean;
  qaHistory: Array<{ question: string; answer: string; model: string; latencyMs: number }>;
  onOpenDraftTab: () => void;
}

const PROVIDER_OPTIONS: Array<{ id: LocalAiProvider; label: string; portHint: string }> = [
  { id: 'ollama', label: 'Ollama', portHint: ':11434' },
  { id: 'llama-cpp', label: 'llama.cpp server', portHint: ':8080 (Fastest CPU)' },
  { id: 'lm-studio', label: 'LM Studio', portHint: ':1234 (GUI)' },
  { id: 'openai-compat', label: 'Custom OpenAI-Compat', portHint: 'Custom URL' },
];

const QUICK_QUESTIONS = [
  'How does my current deck beat this Act Boss, and what 2 card types should I hunt next?',
  'Should I take aggressive Elite paths or play safe for Campfires right now?',
  'Which card in my deck is my #1 Smith upgrade and which is my #1 Shop removal?',
];

export const OllamaCoachTab: React.FC<OllamaCoachTabProps> = ({
  run,
  codex,
  draft,
  scanMode,
  onChangeScanMode,
  aiProvider,
  onChangeAiProvider,
  customBaseUrl,
  onChangeCustomBaseUrl,
  runtimeDiscovery,
  ollamaStatus,
  visionModel,
  chatModel,
  onChangeVisionModel,
  onChangeChatModel,
  onRefreshStatus,
  onStartOllama,
  isStartingOllama,
  onBuildCustomModel,
  isBuildingCustomModel,
  isDeciding,
  lastDecision,
  onRequestDecision,
  isScanning,
  lastScan,
  scanError,
  onScanScreen,
  onAnalyzeUploadedImage,
  onAskCoach,
  isAsking,
  qaHistory,
  onOpenDraftTab,
}) => {
  const [question, setQuestion] = useState('');
  const [customBaseModel, setCustomBaseModel] = useState('qwen2.5:0.5b');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const isElectron = Boolean(window.spireCoach?.isElectron);
  const hasCustomSts2Model = Boolean(
    ollamaStatus.customModelReady ||
      ollamaStatus.models.some((m) => /^spire-coach-sts2(?::|$)/i.test(m)),
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              onAnalyzeUploadedImage(reader.result, 'Clipboard Screenshot');
            }
          };
          reader.readAsDataURL(blob);
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onAnalyzeUploadedImage]);

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || isAsking) return;
    setQuestion('');
    await onAskCoach(q);
  };

  return (
    <div className="grid-asymmetric">
      {/* Left: Hybrid Instant OCR + Local VLM Screen Reader */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Zap size={15} />
              Screen Reader Engine (Instant OCR &amp; Local VLM)
            </h2>
            <span className="panel-subtitle">
              Windows Native OCR runs in ~0.3s (0 VRAM, zero lag) and scores detected cards directly
              against all 595 Spire Codex cards
            </span>
          </div>
          <div className="chip-row">
            <span className="badge badge-sage">
              <Cpu size={11} />
              {scanMode === 'fast-ocr' ? 'Fast OCR (~0.3s)' : 'Vision LLM'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRefreshStatus}
              title="Re-probe local OCR, Ollama, llama.cpp, and LM Studio"
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        {/* Scan Mode Toggle */}
        <div className="grid-2" style={{ marginBottom: 12 }}>
          <button
            type="button"
            className={`panel ${scanMode === 'fast-ocr' ? 'btn-active' : ''}`}
            style={{ textAlign: 'left', cursor: 'pointer', padding: '10px 12px' }}
            onClick={() => onChangeScanMode('fast-ocr')}
          >
            <div className="compact-row" style={{ marginBottom: 3 }}>
              <strong style={{ color: 'var(--brass-bright)', fontSize: 12.5 }}>
                <Zap size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                Instant Windows OCR (Recommended)
              </strong>
              <span className="badge badge-sage">~0.3s · 0 VRAM</span>
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              Native WinRT OCR + fuzzy Codex card matcher + deterministic Beam-Search combat math.
              Zero GPU/CPU stutter on laptops.
            </div>
          </button>

          <button
            type="button"
            className={`panel ${scanMode === 'vlm' ? 'btn-active' : ''}`}
            style={{ textAlign: 'left', cursor: 'pointer', padding: '10px 12px' }}
            onClick={() => onChangeScanMode('vlm')}
          >
            <div className="compact-row" style={{ marginBottom: 3 }}>
              <strong style={{ color: 'var(--ivory)', fontSize: 12.5 }}>
                <Camera size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                Local Vision LLM (VLM)
              </strong>
              <span className="badge badge-muted">Deep Visual</span>
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              Sends screenshot to Ollama / LM Studio / llama.cpp vision model for non-text visual
              screens (events, map layouts).
            </div>
          </button>
        </div>

        {/* Capture Controls */}
        <div className="chip-row" style={{ marginBottom: 12 }}>
          {isElectron && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isScanning}
              onClick={onScanScreen}
            >
              {scanMode === 'fast-ocr' ? <Zap size={14} /> : <Camera size={14} />}
              {isScanning
                ? 'Scanning STS2 Screen...'
                : scanMode === 'fast-ocr'
                  ? 'Instant OCR Scan (Ctrl+Shift+S)'
                  : 'VLM Vision Scan (Ctrl+Shift+S)'}
            </button>
          )}

          <button
            type="button"
            className="btn"
            disabled={isScanning}
            onClick={() => imageInputRef.current?.click()}
          >
            <ImagePlus size={14} />
            Upload Screenshot (or Press Ctrl+V)
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  onAnalyzeUploadedImage(reader.result, file.name);
                }
              };
              reader.readAsDataURL(file);
              e.target.value = '';
            }}
          />
        </div>

        {scanError && (
          <div className="verdict-banner verdict-lethal" style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12.5 }}>{scanError}</div>
          </div>
        )}

        {/* Latest Scan Output */}
        {lastScan ? (
          <div className="panel" style={{ background: 'var(--bg-inset)' }}>
            <div className="compact-row" style={{ marginBottom: 8 }}>
              <div className="chip-row">
                <span className="badge badge-brass">
                  Screen: {lastScan.vision.screenType.replace('_', ' ')}
                </span>
                <span className="badge badge-muted">{lastScan.model}</span>
                <span className="mono muted" style={{ fontSize: 11.5 }}>
                  {lastScan.latencyMs < 1000
                    ? `${lastScan.latencyMs}ms`
                    : `${(lastScan.latencyMs / 1000).toFixed(1)}s`}
                </span>
              </div>
              {lastScan.sourceName && (
                <span className="muted" style={{ fontSize: 11.5 }}>
                  {lastScan.sourceName}
                </span>
              )}
            </div>

            <div className="verdict-headline" style={{ fontSize: 14.5, marginBottom: 4 }}>
              {lastScan.vision.tacticalCall}
            </div>
            {lastScan.vision.reasoning && (
              <div className="stone" style={{ fontSize: 12.5, marginBottom: 10 }}>
                {lastScan.vision.reasoning}
              </div>
            )}

            {lastScan.vision.matchedCardIds.length > 0 && (
              <div className="pattern-box" style={{ marginBottom: 10 }}>
                <div className="compact-row" style={{ marginBottom: 4 }}>
                  <strong style={{ color: 'var(--brass-bright)', fontSize: 12 }}>
                    <Sparkles size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                    Matched to Spire Codex ({draft.verdict})
                  </strong>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={onOpenDraftTab}
                  >
                    Open Full 3-Card Breakdown
                  </button>
                </div>
                <div className="chip-row" style={{ marginBottom: 4 }}>
                  {lastScan.vision.matchedCardIds.map((id) => (
                    <span key={id} className="badge badge-sage">
                      {codex.getCard(id)?.name ?? formatDisplayName(id)}
                    </span>
                  ))}
                </div>
                <div style={{ fontSize: 12 }}>{draft.headline}</div>
              </div>
            )}

            {(lastScan.vision.enemyIntentSummary || lastScan.vision.incomingDamage > 0) && (
              <div className="move-row" style={{ marginBottom: 6 }}>
                <span>
                  <Swords size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
                  <strong>Visible Intent:</strong> {lastScan.vision.enemyIntentSummary || 'Attack'}
                </span>
                {lastScan.vision.incomingDamage > 0 && (
                  <span className="badge badge-crimson mono">
                    {lastScan.vision.incomingDamage} DMG
                  </span>
                )}
              </div>
            )}

            {lastScan.vision.handCards.length > 0 && (
              <div className="muted" style={{ fontSize: 11.5 }}>
                <strong>Detected Hand:</strong> {lastScan.vision.handCards.join(', ')}
              </div>
            )}
          </div>
        ) : (
          <div className="pattern-box">
            Press <strong>Ctrl+Shift+S</strong> on any STS2 Card Reward, Shop, Campfire, or Combat
            screen. <strong>Instant Windows OCR</strong> reads card titles in ~0.3s and grades them
            instantly using live Spire Codex win rates + your Beam-Search Turn Solver.
          </div>
        )}
      </section>

      {/* Right: Multi-Runtime Local AI Tactical Coach (llama.cpp / LM Studio / Ollama) */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Bot size={15} />
              Local AI Runtime &amp; Tactical Coach
            </h2>
            <span className="panel-subtitle">
              Supports <code>llama.cpp</code> server, LM Studio, Ollama &amp; OpenAI-compatible local
              servers
            </span>
          </div>
          <span className={`badge ${ollamaStatus.available ? 'badge-sage' : 'badge-ochre'}`}>
            {ollamaStatus.available ? `${aiProvider} Online` : `${aiProvider} Offline`}
          </span>
        </div>

        {/* Provider Runtime Selector */}
        <div className="subtabs" style={{ marginBottom: 10 }}>
          {PROVIDER_OPTIONS.map((p) => {
            const detected =
              p.id !== 'openai-compat' ? runtimeDiscovery?.runtimes?.[p.id]?.available : false;
            return (
              <button
                key={p.id}
                type="button"
                className={`btn btn-sm ${aiProvider === p.id ? 'btn-active' : ''}`}
                onClick={() => onChangeAiProvider(p.id)}
              >
                {p.label}
                {detected ? ' ●' : ''}
              </button>
            );
          })}
        </div>

        {aiProvider === 'openai-compat' && (
          <div style={{ marginBottom: 10 }}>
            <input
              type="text"
              className="input input-mono"
              style={{ width: '100%' }}
              placeholder="http://127.0.0.1:1234"
              value={customBaseUrl}
              onChange={(e) => onChangeCustomBaseUrl(e.target.value)}
            />
          </div>
        )}

        {/* Models & Start button */}
        <div className="grid-2" style={{ marginBottom: 10 }}>
          <label className="kpi-box">
            <span className="kpi-label">Chat Model (Tactical Q&amp;A)</span>
            <select
              className="select"
              style={{ width: '100%', marginTop: 4 }}
              value={chatModel}
              onChange={(e) => onChangeChatModel(e.target.value)}
            >
              {ollamaStatus.models.length > 0 ? (
                ollamaStatus.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))
              ) : (
                <option value={chatModel}>{chatModel}</option>
              )}
            </select>
          </label>

          <label className="kpi-box">
            <span className="kpi-label">Vision Model (Optional VLM)</span>
            <select
              className="select"
              style={{ width: '100%', marginTop: 4 }}
              value={visionModel}
              onChange={(e) => onChangeVisionModel(e.target.value)}
            >
              {ollamaStatus.models.length > 0 ? (
                ollamaStatus.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))
              ) : (
                <option value={visionModel}>{visionModel}</option>
              )}
            </select>
          </label>
        </div>

        {!ollamaStatus.available && aiProvider === 'ollama' && (
          <div className="verdict-banner verdict-skip" style={{ marginBottom: 10, padding: '8px 10px' }}>
            <div className="stone" style={{ fontSize: 12 }}>
              Ollama not running on <code>127.0.0.1:11434</code>.
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={isStartingOllama}
              onClick={onStartOllama}
            >
              <Play size={12} />
              {isStartingOllama ? 'Starting...' : 'Start Ollama'}
            </button>
          </div>
        )}

        {!ollamaStatus.available && aiProvider !== 'ollama' && (
          <div className="pattern-box" style={{ marginBottom: 10, fontSize: 11.5 }}>
            {aiProvider === 'llama-cpp'
              ? 'Start llama.cpp server: llama-server -m your-model.gguf --port 8080 -t 4 (faster CPU inference than Ollama).'
              : aiProvider === 'lm-studio'
                ? 'Open LM Studio → Local Server → Start Server on http://127.0.0.1:1234.'
                : 'Point the URL above to any OpenAI-compatible local server (/v1/chat/completions).'}
          </div>
        )}

        {/* Custom Slay the Spire 2 Ollama Model + 1-Click Codex-RAG Decision Engine */}
        <div
          className="panel"
          style={{
            background: 'var(--bg-inset)',
            marginBottom: 12,
            borderColor: hasCustomSts2Model ? 'rgba(99, 164, 116, 0.45)' : 'var(--brass-border-strong)',
          }}
        >
          <div className="compact-row" style={{ marginBottom: 6 }}>
            <div>
              <strong style={{ color: 'var(--brass-bright)', fontSize: 12.5 }}>
                <Sparkles size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                Custom STS2 Ollama Model (<code>spire-coach-sts2</code>)
              </strong>
              <div className="muted" style={{ fontSize: 11 }}>
                Baked with STS2 acts, characters &amp; 4-thread CPU tuning + live Spire Codex RAG
              </div>
            </div>
            <span className={`badge ${hasCustomSts2Model ? 'badge-sage' : 'badge-ochre'}`}>
              {hasCustomSts2Model ? 'Installed & Active' : 'Not Built Yet'}
            </span>
          </div>

          <div className="chip-row" style={{ marginBottom: 8 }}>
            <select
              className="select"
              style={{ fontSize: 11.5, padding: '4px 7px' }}
              value={customBaseModel}
              onChange={(e) => setCustomBaseModel(e.target.value)}
              title="Base Ollama model for building spire-coach-sts2"
            >
              <option value="qwen2.5:0.5b">Turbo: qwen2.5:0.5b (3–4× Faster CPU)</option>
              <option value="qwen2.5:1.5b">Balanced: qwen2.5:1.5b (Deeper Reasoning)</option>
            </select>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={isBuildingCustomModel}
              onClick={() => onBuildCustomModel(customBaseModel)}
            >
              <Hammer size={12} />
              {isBuildingCustomModel
                ? 'Building Model...'
                : hasCustomSts2Model
                  ? 'Rebuild from Codex'
                  : 'Build spire-coach-sts2'}
            </button>
          </div>

          <div className="muted" style={{ fontSize: 10.5, textTransform: 'uppercase', marginBottom: 5 }}>
            1-Click Codex-Grounded Decision Calls
          </div>
          <div className="chip-row">
            {(
              [
                ['draft', 'Draft Pick/Skip'],
                ['campfire', 'Campfire Rest/Smith'],
                ['boss', 'Act Boss Plan'],
                ['shop', 'Shop Gold Plan'],
                ['ancient', 'Ancient Blessing'],
                ['combat', 'Combat Turn'],
              ] as Array<[Sts2DecisionType, string]>
            ).map(([dtype, label]) => (
              <button
                key={dtype}
                type="button"
                className="btn btn-sm"
                disabled={isDeciding}
                onClick={() => onRequestDecision(dtype)}
              >
                {isDeciding ? '...' : label}
              </button>
            ))}
          </div>

          {lastDecision && (
            <div
              className="pattern-box"
              style={{ marginTop: 10, background: 'rgba(212, 163, 83, 0.08)' }}
            >
              <div className="compact-row" style={{ marginBottom: 4 }}>
                <div className="chip-row">
                  <span className="badge badge-sage">{lastDecision.decision.verdict}</span>
                  <span className="badge badge-brass">{lastDecision.decision.confidence}</span>
                </div>
                <span className="mono muted" style={{ fontSize: 10.5 }}>
                  {lastDecision.model} · {(lastDecision.latencyMs / 1000).toFixed(1)}s
                </span>
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ivory)', marginBottom: 4 }}>
                {lastDecision.decision.primaryCall}
              </div>
              {lastDecision.decision.reasons.length > 0 && (
                <ul className="reason-list" style={{ marginBottom: 4 }}>
                  {lastDecision.decision.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
              {lastDecision.decision.watchOut && (
                <div style={{ fontSize: 11.5, color: 'var(--ochre)', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <AlertTriangle size={12} />
                  <strong>Watch out:</strong> {lastDecision.decision.watchOut}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quick Questions */}
        <div className="chip-row" style={{ marginBottom: 10 }}>
          {QUICK_QUESTIONS.map((q, idx) => (
            <button
              key={idx}
              type="button"
              className="btn btn-sm"
              disabled={isAsking}
              onClick={() => onAskCoach(q)}
              style={{ textAlign: 'left' }}
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmitQuestion} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <input
            type="text"
            className="input"
            style={{ flex: 1 }}
            placeholder="Ask about pathing, boss prep, relics, or card picks..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={isAsking || !question.trim()}>
            <Send size={13} />
            {isAsking ? 'Thinking...' : 'Ask'}
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 300, overflowY: 'auto' }}>
          {qaHistory.length === 0 ? (
            <div className="muted" style={{ fontSize: 12, padding: '12px 4px', textAlign: 'center' }}>
              Grounded in your live {formatDisplayName(run.characterId)} run — runs 100% locally via{' '}
              <code>{aiProvider}</code>.
            </div>
          ) : (
            qaHistory.map((item, idx) => (
              <div key={idx} className="panel" style={{ background: 'var(--bg-inset)', padding: '10px 12px' }}>
                <div className="compact-row" style={{ marginBottom: 5 }}>
                  <strong style={{ color: 'var(--brass-bright)', fontSize: 12 }}>
                    {item.question}
                  </strong>
                  <span className="mono muted" style={{ fontSize: 10.5 }}>
                    {item.model} · {(item.latencyMs / 1000).toFixed(1)}s
                  </span>
                </div>
                <div className="stone" style={{ fontSize: 12.5, whiteSpace: 'pre-line' }}>
                  {item.answer}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
