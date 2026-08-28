import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import { generatePatchesHybrid } from '../patchGeneratorDeterministic.js';
import { renderTemplate } from '../utils/templateLoader.js';
import { buildDefaultSettings } from '../defaults.js';
import { resolveSettings, CLI_FIELD_MAP } from '../settingsLoader.js';

// SPFx 1.24 / React 18 groundwork. The M365 CLI has no 1.24 rules yet, so the
// react instruction ids in the fixture are the historical react rule ids
// (FN001008/9, FN002015/6) — the mechanism under test is id-independent.

const REACT_REPORT = [
  { id: 'FN001008', file: './package.json', resolution: 'npm i -SE react@18.3.1', resolutionType: 'cmd', description: 'Upgrade react', title: 'react', severity: 'Required' },
  { id: 'FN001009', file: './package.json', resolution: 'npm i -SE react-dom@18.3.1', resolutionType: 'cmd', description: 'Upgrade react-dom', title: 'react-dom', severity: 'Required' },
  { id: 'FN002015', file: './package.json', resolution: 'npm i -DE @types/react@18.2.79', resolutionType: 'cmd', description: 'Upgrade @types/react', title: '@types/react', severity: 'Required' },
  { id: 'FN002016', file: './package.json', resolution: 'npm i -DE @types/react-dom@18.2.25', resolutionType: 'cmd', description: 'Upgrade @types/react-dom', title: '@types/react-dom', severity: 'Required' },
  { id: 'FN001001', file: './package.json', resolution: 'npm i -SE @microsoft/sp-core-library@1.24.0', resolutionType: 'cmd', description: 'Upgrade sp-core-library', title: '@microsoft/sp-core-library', severity: 'Required' },
];

function makeSolutionDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pantoum-react18-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'fixture', version: '1.0.0',
    dependencies: { react: '17.0.1', 'react-dom': '17.0.1' },
    devDependencies: { '@types/react': '17.0.45', '@types/react-dom': '17.0.17' },
  }, null, 2));
  return dir;
}

const depPatchNames = (patches: Array<Record<string, unknown>>) =>
  patches
    .filter((p) => p.type === 'updateDependency' || p.type === 'removeDependency')
    .map((p) => p.packageName)
    .sort();

describe('upgrade_react_18 opt-out filter (FILTER003)', () => {
  it('flag on (default): the react-family bumps flow through', async () => {
    const dir = makeSolutionDir();
    try {
      const patches = await generatePatchesHybrid([], dir, REACT_REPORT, 1, true, 'none',
        { ...buildDefaultSettings() } as unknown as Record<string, unknown>);
      const names = depPatchNames(patches as never);
      expect(names).toContain('react');
      expect(names).toContain('react-dom');
      expect(names).toContain('@types/react');
      expect(names).toContain('@types/react-dom');
      expect(names).toContain('@microsoft/sp-core-library');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('flag off: react-family bumps are dropped, everything else kept', async () => {
    const dir = makeSolutionDir();
    try {
      const settings = { ...buildDefaultSettings(), upgrade_react_18: false } as unknown as Record<string, unknown>;
      const patches = await generatePatchesHybrid([], dir, REACT_REPORT, 1, true, 'none', settings);
      const names = depPatchNames(patches as never);
      expect(names).not.toContain('react');
      expect(names).not.toContain('react-dom');
      expect(names).not.toContain('@types/react');
      expect(names).not.toContain('@types/react-dom');
      expect(names).toContain('@microsoft/sp-core-library');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('no settings context: filter follows the built-in default (react flows)', async () => {
    const dir = makeSolutionDir();
    try {
      const patches = await generatePatchesHybrid([], dir, REACT_REPORT, 1, true, 'none');
      expect(depPatchNames(patches as never)).toContain('react');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('upgrade_react_18 settings plumbing', () => {
  it('defaults to true and maps to the CLI layer', () => {
    expect(buildDefaultSettings().upgrade_react_18).toBe(true);
    expect(CLI_FIELD_MAP.upgrade_react_18).toBe('upgradeReact18');
  });

  it('file and override layers resolve correctly', () => {
    expect(resolveSettings({ upgrade_react_18: false } as never).upgrade_react_18).toBe(false);
    expect(resolveSettings({ upgrade_react_18: false } as never, { upgrade_react_18: true } as never).upgrade_react_18).toBe(true);
  });
});

describe('react-17-to-18 migration artifacts', () => {
  const cfg = yaml.load(fs.readFileSync(path.join(process.cwd(), 'pantoum.patches.yml'), 'utf8')) as Record<string, never>;

  it('every aiContext template resolves to an existing template file', () => {
    const contexts = (cfg as Record<string, Record<string, { template?: string }>>).aiContexts;
    expect(Object.keys(contexts).length).toBeGreaterThanOrEqual(3);
    for (const [key, ctx] of Object.entries(contexts)) {
      if (!ctx.template) continue;
      const file = path.join(process.cwd(), 'src', 'templates', `${ctx.template}.md`);
      expect(fs.existsSync(file), `aiContexts.${key} template "${ctx.template}" missing at ${file}`).toBe(true);
    }
  });

  it('the react-18 template renders with the load-bearing markers', () => {
    const rendered = renderTemplate('react-18-migration', { fromVersion: '17.0.1', toVersion: '18.3.1' });
    for (const marker of ["react-dom/client", 'createRoot', 'onDispose', 'unmount()', 'PropsWithChildren']) {
      expect(rendered).toContain(marker);
    }
    // SPFx-specific guard: the once-per-element rule must be stated
    expect(rendered).toMatch(/render\(\) repeatedly|ONCE per DOM element/);
  });

  it('M000018 is present, dormant, and gated on the flag + instruction + version', () => {
    const steps = (cfg as Record<string, Array<Record<string, unknown>>>).manualSteps
      ?? (cfg as Record<string, Array<Record<string, unknown>>>).steps;
    const all = JSON.stringify(cfg);
    expect(all).toContain('"M000018"');
    const m18 = (Object.values(cfg).flat() as Array<Record<string, unknown>>)
      .find((s) => s && typeof s === 'object' && (s as { id?: string }).id === 'M000018') as Record<string, unknown> | undefined;
    expect(m18).toBeDefined();
    expect(m18!.enabled).toBe(false);
    expect(m18!.aiContext).toBe('react-17-to-18');
    const condStr = JSON.stringify(m18!.condition);
    expect(condStr).toContain('settingEnabled');
    expect(condStr).toContain('upgrade_react_18');
    expect(condStr).toContain('instructionPresent');
    expect(condStr).toContain('packageVersion');
  });

  it('verification patterns match the removed APIs and spare the new ones', () => {
    const contexts = (cfg as Record<string, Record<string, { verificationPatterns?: Array<{ pattern: string }> }>>).aiContexts;
    const patterns = (contexts['react-17-to-18'].verificationPatterns ?? []).map((p) => new RegExp(p.pattern));
    const shouldMatch = ['ReactDom.render(element, this.domElement);', 'ReactDOM.render(el, node)', 'ReactDom.unmountComponentAtNode(this.domElement);', 'ReactDOM.hydrate(el, node)'];
    const shouldNotMatch = ['this._root.render(element);', 'this._root?.unmount();', 'createRoot(this.domElement)', 'hydrateRoot(container, element)'];
    for (const line of shouldMatch) {
      expect(patterns.some((re) => re.test(line)), `expected a pattern to match: ${line}`).toBe(true);
    }
    for (const line of shouldNotMatch) {
      expect(patterns.some((re) => re.test(line)), `no pattern should match: ${line}`).toBe(false);
    }
  });
});
