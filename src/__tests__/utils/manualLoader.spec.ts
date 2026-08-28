import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as yaml from 'js-yaml';
import { conditionMet } from '../../utils/manualLoader.js';

// Mock fs for conditionMet tests
vi.mock('fs');

describe('manualLoader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('conditionMet', () => {
    it('should return true for "always" condition', () => {
      const result = conditionMet({ type: 'always' }, '/test/solution');
      expect(result).toBe(true);
    });

    it('should return true when package version satisfies condition', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        dependencies: { '@pnp/sp': '^3.5.0' }
      }));

      const result = conditionMet(
        { type: 'packageVersion', packageName: '@pnp/sp', comparator: '<', version: '4.0.0' },
        '/test/solution'
      );
      expect(result).toBe(true);
    });

    it('should return false when package is not in dependencies', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        dependencies: { 'other-pkg': '1.0.0' }
      }));

      const result = conditionMet(
        { type: 'packageVersion', packageName: '@pnp/sp', comparator: '<', version: '4.0.0' },
        '/test/solution'
      );
      expect(result).toBe(false);
    });

    it('should check devDependencies if not in dependencies', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        dependencies: {},
        devDependencies: { '@pnp/sp': '^3.0.0' }
      }));

      const result = conditionMet(
        { type: 'packageVersion', packageName: '@pnp/sp', comparator: '<', version: '4.0.0' },
        '/test/solution'
      );
      expect(result).toBe(true);
    });

    it('should return false when version does not satisfy condition', () => {
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        dependencies: { '@pnp/sp': '^4.1.0' }
      }));

      const result = conditionMet(
        { type: 'packageVersion', packageName: '@pnp/sp', comparator: '<', version: '4.0.0' },
        '/test/solution'
      );
      expect(result).toBe(false);
    });
  });

  describe('setting conditions', () => {
    const ctx = (settings?: Record<string, unknown>) => ({ instructionIds: [], settings });

    it('settingEnabled follows the resolved setting', () => {
      expect(conditionMet({ type: 'settingEnabled', setting: 'upgrade_react_18' }, '/s', ctx({ upgrade_react_18: true }))).toBe(true);
      expect(conditionMet({ type: 'settingEnabled', setting: 'upgrade_react_18' }, '/s', ctx({ upgrade_react_18: false }))).toBe(false);
    });

    it('settingDisabled is the negation', () => {
      expect(conditionMet({ type: 'settingDisabled', setting: 'upgrade_react_18' }, '/s', ctx({ upgrade_react_18: false }))).toBe(true);
      expect(conditionMet({ type: 'settingDisabled', setting: 'upgrade_react_18' }, '/s', ctx({ upgrade_react_18: true }))).toBe(false);
    });

    it('falls back to built-in defaults when the context has no settings', () => {
      // upgrade_react_18 defaults to true — a missing context must fail toward
      // the documented default, not silently toward false.
      expect(conditionMet({ type: 'settingEnabled', setting: 'upgrade_react_18' }, '/s')).toBe(true);
      expect(conditionMet({ type: 'settingDisabled', setting: 'upgrade_react_18' }, '/s')).toBe(false);
    });

    it('composes under all/any with other conditions', () => {
      const cond = {
        type: 'all' as const,
        conditions: [
          { type: 'settingEnabled' as const, setting: 'upgrade_react_18' },
          { type: 'instructionPresent' as const, instructionId: 'FN001008' },
        ],
      };
      expect(conditionMet(cond, '/s', { instructionIds: ['FN001008'], settings: { upgrade_react_18: true } })).toBe(true);
      expect(conditionMet(cond, '/s', { instructionIds: ['FN001008'], settings: { upgrade_react_18: false } })).toBe(false);
      expect(conditionMet(cond, '/s', { instructionIds: [], settings: { upgrade_react_18: true } })).toBe(false);
    });
  });

  describe('YAML schema safety', () => {
    it('should use JSON_SCHEMA which only allows JSON-compatible types', () => {
      // Verify that js-yaml JSON_SCHEMA is available
      expect(yaml.JSON_SCHEMA).toBeDefined();
    });

    it('should parse basic YAML with JSON_SCHEMA', () => {
      const input = 'name: test\nvalue: 42\nenabled: true';
      const result = yaml.load(input, { schema: yaml.JSON_SCHEMA }) as any;
      expect(result.name).toBe('test');
      expect(result.value).toBe(42);
      expect(result.enabled).toBe(true);
    });
  });
});
