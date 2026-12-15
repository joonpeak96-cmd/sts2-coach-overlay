import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  ImagePlus,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Swords,
} from 'lucide-react';
import type { DraftRecommendation } from '../engine/draftEngine';
import type { OllamaScanReport, OllamaStatus, RunState } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName } from '../utils/formatText';

interface OllamaCoachTabProps {
  run: RunState;
  codex: CodexIndex;
  draft: DraftRecommendation;
  ollamaStatus: OllamaStatus;
  visionModel: string;
  chatModel: string;
  onChangeVisionModel: (model: string) => void;
  onChangeChatModel: (model: string) => void;
  onRefreshStatus: () => void;
  onStartOllama: () => void;
  isStartingOllama: boolean;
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

const QUICK_QUESTIONS = [
  'How does my current deck beat this Act Boss, and what 2 card types should I hunt next?',
  'Should I take aggressive Elite paths or play safe for Campfires right now?',
  'Which card in my deck is my #1 Smith upgrade and which is my #1 Shop removal?',
];

export const OllamaCoachTab: React.FC<OllamaCoachTabProps> = ({
  run,
  codex,
  draft,
  ollamaStatus,
  visionModel,
  chatModel,
  onChangeVisionModel,
  onChangeChatModel,
  onRefreshStatus,
  onStartOllama,
  isStartingOllama,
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
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const isElectron = Boolean(window.spireCoach?.isElectron);

  // Support Ctrl+V pasting a screenshot directly in this tab (great for browser companion)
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
      {/* Left: Ollama Vision Screen Reader */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Camera size={15} />
              Ollama Live Screen Reader
            </h2>
            <span className="panel-subtitle">
              Reads visible STS2 card rewards, hand &amp; enemy intents locally — then scores cards
              with Spire Codex
            </span>
          </div>
          <div className="chip-row">
            <span className={`badge ${ollamaStatus.available ? 'badge-sage' : 'badge-ochre'}`}>
              {ollamaStatus.available ? 'Ollama Online' : 'Ollama Offline'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRefreshStatus}
              title="Re-check http://127.0.0.1:11434"
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        {/* Status / Start Banner */}
        {!ollamaStatus.available && (
          <div className="verdict-banner verdict-skip" style={{ marginBottom: 12 }}>
            <div>
              <div className="verdict-headline" style={{ fontSize: 13.5 }}>
                Local Ollama Server Not Running
              </div>
              <div className="stone" style={{ fontSize: 12 }}>
                {ollamaStatus.error || 'Start Ollama locally (127.0.0.1:11434) to enable live screen reading.'}
              </div>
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

        {/* Model Selection & Capture Controls */}
        <div className="grid-2" style={{ marginBottom: 12 }}>
          <label className="kpi-box">
            <span className="kpi-label">Vision Model (Screen Reader)</span>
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

          <label className="kpi-box">
            <span className="kpi-label">Fast Chat Model (Tactical Q&amp;A)</span>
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
        </div>

        <div className="chip-row" style={{ marginBottom: 12 }}>
          {isElectron && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isScanning}
              onClick={onScanScreen}
            >
              <Camera size={14} />
              {isScanning ? 'Scanning STS2 Screen...' : 'Scan STS2 Screen (Ctrl+Shift+S)'}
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

        {/* Latest Vision Result */}
        {lastScan ? (
          <div className="panel" style={{ background: 'var(--bg-inset)' }}>
            <div className="compact-row" style={{ marginBottom: 8 }}>
              <div className="chip-row">
                <span className="badge badge-brass">
                  Screen: {lastScan.vision.screenType.replace('_', ' ')}
                </span>
                <span className="badge badge-muted">{lastScan.model}</span>
                <span className="mono muted" style={{ fontSize: 11.5 }}>
                  {(lastScan.latencyMs / 1000).toFixed(1)}s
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
            Press <strong>Ctrl+Shift+S</strong> while playing Slay the Spire 2 (or paste any
            screenshot with <strong>Ctrl+V</strong>) to let <code>{visionModel}</code> read the
            screen and feed visible reward cards directly into Spire Coach&apos;s Codex scorer.
          </div>
        )}
      </section>

      {/* Right: Fast Local Tactical Q&A */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Bot size={15} />
              Local Tactical Coach ({chatModel})
            </h2>
            <span className="panel-subtitle">
              Grounded in your live {formatDisplayName(run.characterId)} save, deck pillars &amp; Act{' '}
              {run.actNumber} Boss
            </span>
          </div>
        </div>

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

        <form onSubmit={handleSubmitQuestion} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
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

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
          {qaHistory.length === 0 ? (
            <div className="muted" style={{ fontSize: 12, padding: '16px 4px', textAlign: 'center' }}>
              Ask any question above — runs 100% locally via Ollama with zero external API keys.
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
