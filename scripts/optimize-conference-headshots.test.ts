import { describe, expect, it } from 'vitest';
import { parseOptimizeHeadshotsArguments } from './optimize-conference-headshots';

describe('optimize-conference-headshots CLI safeguards', () => {
  it('defaults to safe dry-run mode unless --apply is explicitly passed', () => {
    expect(parseOptimizeHeadshotsArguments([])).toEqual({
      apply: false,
      help: false,
      maxEdge: 960,
      thresholdBytes: 200 * 1024,
    });
    expect(parseOptimizeHeadshotsArguments(['--apply', '--threshold-kb=150', '--max-edge=800'])).toEqual({
      apply: true,
      help: false,
      maxEdge: 800,
      thresholdBytes: 150 * 1024,
    });
  });

  it('rejects out-of-range thresholds and unknown flags', () => {
    expect(() => parseOptimizeHeadshotsArguments(['--threshold-kb=10'])).toThrow('--threshold-kb');
    expect(() => parseOptimizeHeadshotsArguments(['--max-edge=100'])).toThrow('--max-edge');
    expect(() => parseOptimizeHeadshotsArguments(['--force'])).toThrow('Unknown argument');
  });
});
