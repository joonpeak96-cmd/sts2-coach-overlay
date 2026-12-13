import { describe, expect, it } from 'vitest';
import { formatSts2Text, normalizeSts2Id } from '../src/utils/formatText';

describe('STS2 Rich-Text Token Formatting & ID Normalization', () => {
  it('formats prefixed energy, standalone energy, star tokens, and strips BBCode tags', () => {
    expect(
      formatSts2Text(
        'Deal 18 damage.\nAdd a 0[energy:1] copy of this card into your [gold]Discard Pile[/gold].',
      ),
    ).toBe('Deal 18 damage.\nAdd a 0 Energy copy of this card into your Discard Pile.');

    expect(formatSts2Text('Gain [energy:2]. Gain [star:3].')).toBe('Gain 2 Energy. Gain 3 Star.');
    expect(formatSts2Text('Deal [blue]X[/blue] damage to [b]ALL[/b] enemies.')).toBe(
      'Deal X damage to ALL enemies.',
    );
  });

  it('normalizes STS2 prefixed and PascalCase IDs cleanly', () => {
    expect(normalizeSts2Id('CARD.STRIKE_IRONCLAD')).toBe('STRIKE_IRONCLAD');
    expect(normalizeSts2Id('RELIC.BURNING_BLOOD')).toBe('BURNING_BLOOD');
    expect(normalizeSts2Id('CHARACTER.NECROBINDER')).toBe('NECROBINDER');
    expect(normalizeSts2Id('ENCOUNTER.VANTOM_BOSS')).toBe('VANTOM_BOSS');
    expect(normalizeSts2Id('BurningBlood')).toBe('BURNING_BLOOD');
  });
});
