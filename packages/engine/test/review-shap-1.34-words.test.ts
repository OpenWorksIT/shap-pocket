/**
 * From Shap 1.34's review of the words on screen and liability, in the words Pocket shares: what an
 * employer hears at setup about leave, the birth mother's six weeks, and days shown beside the money
 * worked from them.
 */
import { formatDaysExact, PARENT_NOTE, setupCautions } from '@shap/shared';
import { describe, expect, it } from 'vitest';

describe('the words, after Shap 1.34’s reviews', () => {
  it('tells an employer at setup that what they owe their people under labour law is theirs to follow', () => {
    const cautions = setupCautions({ vatRegistered: true, employees: true, payeRegistered: 'yes', uifRegistered: 'yes', sdl: 'yes' });
    expect(cautions).toContainEqual(expect.stringMatching(/^Leave: Shap keeps leave balances .* check it with your accountant or a labour practitioner\.$/));
  });

  it('says a birth mother may not work for six weeks unless she’s certified fit, and a labour practitioner, not an adviser', () => {
    expect(PARENT_NOTE).toMatch(/may not work for six weeks after it, unless a doctor or midwife certifies she’s fit to \(s25\(3\)\)/);
    expect(PARENT_NOTE).toMatch(/labour practitioner/);
    expect(PARENT_NOTE).not.toMatch(/labour adviser/);
  });

  it('shows days to the hundredth beside the money worked from them', () => {
    expect(formatDaysExact(20.79)).toBe('20.79 days');
    expect(formatDaysExact(21)).toBe('21 days');
    expect(formatDaysExact(10.5)).toBe('10.5 days');
  });
});
