import React, { useMemo, useState } from 'react';
import { BookOpen, Flame, ShieldAlert, Skull, Sparkles } from 'lucide-react';
import type { DeckAnalysis } from '../engine/draftEngine';
import { buildMonsterCounterTips } from '../engine/strategyEngine';
import type { CodexMonster } from '../types/codex';
import type { RunState } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, normalizeSts2Id } from '../utils/formatText';

interface BestiaryTabProps {
  run: RunState;
  codex: CodexIndex;
  analysis: DeckAnalysis;
}

const ACT_FILTERS = [
  { id: 'OVERGROWTH', label: 'Act 1 · Overgrowth', match: /overgrowth/i },
  { id: 'UNDERDOCKS', label: 'Act 1 · Underdocks', match: /underdocks/i },
  { id: 'HIVE', label: 'Act 2 · Hive', match: /hive/i },
  { id: 'GLORY', label: 'Act 3 · Glory', match: /glory/i },
  { id: 'ALL', label: 'All Acts', match: /.*/ },
];

export const BestiaryTab: React.FC<BestiaryTabProps> = ({ run, codex, analysis }) => {
  const [selectedAct, setSelectedAct] = useState<string>(run.actId || 'OVERGROWTH');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'Boss' | 'Elite'>('ALL');
  const [showAscension, setShowAscension] = useState<boolean>(run.ascension > 0);
  const [search, setSearch] = useState('');

  const charId = normalizeSts2Id(run.characterId);

  const filteredMonsters = useMemo(() => {
    const actCfg = ACT_FILTERS.find((a) => a.id === selectedAct) ?? ACT_FILTERS[0];
    const q = search.trim().toLowerCase();

    const list: Array<{
      monster: CodexMonster;
      primaryEncounterId: string | null;
      primaryAct: string;
      primaryRoomType: string;
    }> = [];

    for (const m of codex.snapshot.monsters) {
      const isBossOrElite =
        m.type === 'Boss' ||
        m.type === 'Elite' ||
        m.encounters.some((e) => e.room_type === 'Boss' || e.room_type === 'Elite');
      if (!isBossOrElite) continue;

      const matchingEnc =
        m.encounters.find(
          (e) =>
            (e.room_type === 'Boss' || e.room_type === 'Elite') &&
            (selectedAct === 'ALL' || actCfg.match.test(e.act || '')),
        ) ??
        m.encounters.find((e) => selectedAct === 'ALL' || actCfg.match.test(e.act || ''));

      if (selectedAct !== 'ALL' && !matchingEnc) continue;

      const effectiveType =
        matchingEnc?.room_type === 'Boss' || m.type === 'Boss' ? 'Boss' : 'Elite';
      if (roleFilter !== 'ALL' && effectiveType !== roleFilter) continue;

      if (
        q &&
        !m.name.toLowerCase().includes(q) &&
        !m.id.toLowerCase().includes(q) &&
        !(m.attack_pattern?.description || '').toLowerCase().includes(q)
      ) {
        continue;
      }

      list.push({
        monster: m,
        primaryEncounterId: matchingEnc?.encounter_id ?? m.encounters[0]?.encounter_id ?? null,
        primaryAct: matchingEnc?.act ?? m.encounters[0]?.act ?? 'Spire',
        primaryRoomType: effectiveType,
      });
    }

    // Sort: current run's Boss first, then Bosses before Elites, then name
    const runBoss = normalizeSts2Id(run.bossEncounterId || '');
    list.sort((a, b) => {
      const aIsRunBoss = runBoss && normalizeSts2Id(a.primaryEncounterId || '') === runBoss ? 0 : 1;
      const bIsRunBoss = runBoss && normalizeSts2Id(b.primaryEncounterId || '') === runBoss ? 0 : 1;
      if (aIsRunBoss !== bIsRunBoss) return aIsRunBoss - bIsRunBoss;
      if (a.primaryRoomType !== b.primaryRoomType) {
        return a.primaryRoomType === 'Boss' ? -1 : 1;
      }
      return a.monster.name.localeCompare(b.monster.name);
    });

    return list;
  }, [codex, selectedAct, roleFilter, search, run.bossEncounterId]);

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <BookOpen size={15} />
              Bestiary &amp; Boss/Elite Threat Intelligence
            </h2>
            <span className="panel-subtitle">
              Move state machines, Ascension values, Innate Powers, and {formatDisplayName(charId)}{' '}
              Codex Fatal Rates &amp; Avg Damage
            </span>
          </div>
          <div className="chip-row">
            <button
              type="button"
              className={`btn btn-sm ${showAscension ? 'btn-active' : ''}`}
              onClick={() => setShowAscension((v) => !v)}
            >
              <Flame size={12} />
              {showAscension ? 'Ascension Values ON' : 'Normal Values'}
            </button>
          </div>
        </div>

        <div className="compact-row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div className="subtabs">
            {ACT_FILTERS.map((act) => (
              <button
                key={act.id}
                type="button"
                className={`btn btn-sm ${selectedAct === act.id ? 'btn-active' : ''}`}
                onClick={() => setSelectedAct(act.id)}
              >
                {act.label}
                {act.id === run.actId ? ' ★' : ''}
              </button>
            ))}
          </div>

          <div className="chip-row">
            {(['ALL', 'Boss', 'Elite'] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={`btn btn-sm ${roleFilter === r ? 'btn-primary' : ''}`}
                onClick={() => setRoleFilter(r)}
              >
                {r === 'ALL' ? 'Bosses & Elites' : r === 'Boss' ? 'Bosses' : 'Elites'}
              </button>
            ))}
            <input
              type="text"
              className="input"
              style={{ width: 175 }}
              placeholder="Filter threat name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </section>

      <div className="grid-2">
        {filteredMonsters.map(({ monster, primaryEncounterId, primaryAct, primaryRoomType }) => {
          const encStat = primaryEncounterId ? codex.getEncounterStat(primaryEncounterId) : undefined;
          const charStat = encStat?.characters.find(
            (c) => normalizeSts2Id(c.character) === charId,
          );

          const fatalRate =
            charStat && charStat.total > 0
              ? ((charStat.fatal / charStat.total) * 100).toFixed(2)
              : encStat && encStat.total > 0
                ? ((encStat.fatal / encStat.total) * 100).toFixed(2)
                : null;
          const avgDamage = charStat?.avg_damage ?? encStat?.avg_damage ?? null;
          const avgTurns = charStat?.avg_turns ?? encStat?.avg_turns ?? null;

          const minHp = showAscension
            ? (monster.min_hp_ascension ?? monster.min_hp)
            : monster.min_hp;
          const maxHp = showAscension
            ? (monster.max_hp_ascension ?? monster.max_hp)
            : monster.max_hp;
          const hpLabel =
            minHp !== null && maxHp !== null && maxHp !== minHp
              ? `${minHp}–${maxHp} HP`
              : `${minHp ?? maxHp ?? '?'} HP`;

          const tips = buildMonsterCounterTips(monster, run, analysis);
          const isCurrentRunBoss =
            Boolean(run.bossEncounterId) &&
            Boolean(primaryEncounterId) &&
            normalizeSts2Id(run.bossEncounterId!) === normalizeSts2Id(primaryEncounterId!);

          return (
            <article key={monster.id} className="monster-card">
              <div className="compact-row" style={{ alignItems: 'flex-start' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <h3
                      style={{
                        margin: 0,
                        fontFamily: 'var(--font-display)',
                        fontSize: 15,
                        color: 'var(--ivory)',
                      }}
                    >
                      {monster.name}
                    </h3>
                    <span
                      className={`badge ${
                        primaryRoomType === 'Boss' ? 'badge-crimson' : 'badge-ochre'
                      }`}
                    >
                      {primaryRoomType}
                    </span>
                    {isCurrentRunBoss && (
                      <span className="badge badge-brass">ACTIVE ACT BOSS</span>
                    )}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {primaryAct} · <strong className="mono stone">{hpLabel}</strong>
                    {showAscension ? ' (Asc)' : ''}
                  </div>
                </div>

                {fatalRate !== null && (
                  <div style={{ textAlign: 'right' }}>
                    <div className="mono" style={{ fontSize: 13, color: 'var(--crimson)', fontWeight: 700 }}>
                      <Skull size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                      {fatalRate}% Fatal
                    </div>
                    <div className="muted mono" style={{ fontSize: 11 }}>
                      {avgDamage !== null ? `${avgDamage} avg dmg` : ''}{' '}
                      {avgTurns !== null ? `· ${avgTurns}t` : ''}
                    </div>
                  </div>
                )}
              </div>

              {/* Innate Powers */}
              {monster.innate_powers.length > 0 && (
                <div className="chip-row">
                  <span className="muted" style={{ fontSize: 11 }}>
                    Innate:
                  </span>
                  {monster.innate_powers.map((ip, idx) => {
                    const amt = showAscension
                      ? (ip.amount_ascension ?? ip.amount)
                      : ip.amount;
                    return (
                      <span key={idx} className="badge badge-steel">
                        {formatDisplayName(ip.power_id)}
                        {amt !== null ? ` ${amt}` : ''}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* State Machine Description */}
              {monster.attack_pattern?.description && (
                <div className="pattern-box">
                  <div className="muted" style={{ fontSize: 10.5, textTransform: 'uppercase', marginBottom: 2 }}>
                    Move State Machine ({monster.attack_pattern.type})
                  </div>
                  {monster.attack_pattern.description}
                </div>
              )}

              {/* Moves list */}
              {monster.moves.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {monster.moves.map((mv) => {
                    const dmgVal = showAscension
                      ? (mv.damage?.ascension ?? mv.damage?.normal ?? null)
                      : (mv.damage?.normal ?? null);
                    const hits = mv.damage?.hit_count ?? 1;

                    return (
                      <div key={mv.id} className="move-row">
                        <span>
                          <strong>{mv.name}</strong>{' '}
                          <span className="muted">({mv.intent})</span>
                        </span>
                        <span className="mono" style={{ color: 'var(--brass-bright)' }}>
                          {dmgVal !== null
                            ? hits > 1
                              ? `${dmgVal}×${hits} dmg`
                              : `${dmgVal} dmg`
                            : ''}
                          {mv.block ? `${dmgVal !== null ? ' · ' : ''}${mv.block} blk` : ''}
                          {mv.heal ? ` +${mv.heal} HP` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tailored Deck Counter-Tips */}
              <div style={{ marginTop: 2 }}>
                <div
                  style={{
                    fontSize: 11,
                    textTransform: 'uppercase',
                    color: 'var(--brass)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    marginBottom: 4,
                  }}
                >
                  <Sparkles size={11} />
                  Tailored Counter-Tips for Your Deck
                </div>
                <ul className="reason-list">
                  {tips.map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
              </div>
            </article>
          );
        })}
      </div>

      {filteredMonsters.length === 0 && (
        <section className="panel" style={{ textAlign: 'center', padding: 26 }}>
          <ShieldAlert size={20} color="var(--brass)" />
          <div style={{ marginTop: 6 }} className="stone">
            No Boss or Elite threats match this Act/filter combination.
          </div>
        </section>
      )}
    </>
  );
};
