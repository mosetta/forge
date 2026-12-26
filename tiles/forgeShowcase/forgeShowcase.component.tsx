/**
 * @ui-surface none — Public marketing showcase landing page for the Forge palette project
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { defineComponentSide, useAddToHead, useIsPreviewMode, useSettings, useStyler } from '@mosetta/react';
import { PlatformTheme, ThemeToggle, usePlatformTheme } from '@mosetta/ui';
import '@mosetta/ui/base.css';
import '@mosetta/ui/platform-theme.css';
import './forgeShowcase.styles.css';

export interface IForgeShowcaseSettings {
  readonly cabinetOrigin?: string;
  readonly docsOrigin?: string;
  readonly projectOrigin?: string;
}

const DEFAULT_SETTINGS: Required<IForgeShowcaseSettings> = {
  cabinetOrigin: 'https://platform.mosetta.link',
  docsOrigin: 'https://docs.mosetta.dev',
  projectOrigin: 'https://forge.mosetta.link',
};

type TWorkflowStageId = 'typecheck' | 'preview' | 'release';

interface IWorkflowStage {
  readonly id: TWorkflowStageId;
  readonly label: string;
  readonly mcpTool: string;
  readonly command: string;
  readonly status: string;
  readonly duration: string;
  readonly artifact: string;
  readonly logs: readonly string[];
}

const WORKFLOW_STAGES: readonly IWorkflowStage[] = [
  {
    id: 'typecheck',
    label: '1. WASM Typecheck',
    mcpTool: 'check_code',
    command: 'forge check --in-browser-wasm tiles/pricingCard/pricingCard.component.tsx',
    status: '0 errors · strict TypeScript',
    duration: '140 ms (local worker)',
    artifact: 'diagnostics.json',
    logs: [
      'Loaded esbuild.wasm + TypeScript standard lib archive in browser worker',
      'Checked 3 source files in tiles/pricingCard/ against @mosetta/react types',
      'Verified passive defineComponentSide export and CSS scope tokens',
    ],
  },
  {
    id: 'preview',
    label: '2. Draft Build & Preview',
    mcpTool: 'build_draft',
    command: 'forge build-draft --target isolate-preview',
    status: 'Draft #4 ready for preview',
    duration: '1.2 s (isolated builder)',
    artifact: 'draft/pricingCard@0.1.0-draft.4',
    logs: [
      'Bundled client component + scoped CSS with content-addressed hashes',
      'Compiled server action isolate with declared capability checks',
      'Mounted live interactive preview inside /workbench/forge without touching prod',
    ],
  },
  {
    id: 'release',
    label: '3. Immutable Release',
    mcpTool: 'release_code',
    command: 'forge release --version 0.1.0 --verify-integrity',
    status: 'Published · SHA-256 verified',
    duration: '680 ms',
    artifact: 'catalog/index.json → 0.1.0',
    logs: [
      'Verified SHA-256 manifest integrity for every public and server artifact',
      'Updated project code catalog with immutable release @site/tiles@0.1.0',
      'Ready to drop onto pages in Workbench or share via Install Deep-link',
    ],
  },
] as const;

const HIGHLIGHTS = [
  {
    title: 'In-Browser WebAssembly Checks',
    body: 'Run esbuild and TypeScript diagnostics directly inside a browser Web Worker before submitting a single draft build.',
  },
  {
    title: 'Isolated Draft Builds & Previews',
    body: 'Compile custom tiles and server actions on demand, test them live in /workbench/forge, and keep production traffic untouched.',
  },
  {
    title: 'Controlled Immutable Releases',
    body: 'Promote verified drafts into content-addressed releases with SHA-256 manifests ready for immediate reuse across pages.',
  },
  {
    title: 'MCP Actions for AI Workflows',
    body: 'Exposes check_code, build_draft, and release_code tools so coding assistants can iterate safely inside your project.',
  },
] as const;

function installHrefOf(cabinetOrigin: string, projectOrigin: string): string {
  const from = typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)
    ? window.location.origin
    : projectOrigin;
  const base = cabinetOrigin.replace(/\/+$/, '');
  return `${base}/install?${new URLSearchParams({ from, palette: '@mosetta/forge' }).toString()}`;
}

function ForgeWorkflowPreview(): ReactElement {
  const [stageIndex, setStageIndex] = useState(0);
  const stage = WORKFLOW_STAGES[stageIndex] ?? WORKFLOW_STAGES[0];
  const nextStage = () => setStageIndex((prev) => (prev + 1) % WORKFLOW_STAGES.length);

  return (
    <section className="fgsc-studio"
             aria-label="Interactive Forge workflow preview"
             data-test-id="forge-showcase-preview">
      <div className="fgsc-studio__bar">
        <span className="fgsc-badge">@mosetta/forge · Local tile build pipeline preview</span>
        <div className="fgsc-steps"
             role="group"
             aria-label="Forge pipeline stages">
          {WORKFLOW_STAGES.map((item, index) => (
            <button key={item.id}
                    type="button"
                    className={`fgsc-step${stage.id === item.id ? ' fgsc-step--active' : ''}`}
                    data-test-id={`forge-showcase-stage-${item.id}`}
                    onClick={() => setStageIndex(index)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="fgsc-studio__grid">
        <div className="fgsc-console"
             data-test-id="forge-showcase-console">
          <div className="fgsc-console__cmd">$ {stage.command}</div>
          <ol className="fgsc-console__log">
            {stage.logs.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
        </div>

        <aside className="fgsc-panel"
               aria-label="Current stage details">
          <strong className="fgsc-card__title">{stage.label}</strong>
          <span className="fgsc-status">{stage.status}</span>
          <dl className="fgsc-meta">
            <div className="fgsc-meta__row">
              <dt>MCP tool</dt>
              <dd>{stage.mcpTool}</dd>
            </div>
            <div className="fgsc-meta__row">
              <dt>Duration</dt>
              <dd>{stage.duration}</dd>
            </div>
            <div className="fgsc-meta__row">
              <dt>Output</dt>
              <dd>{stage.artifact}</dd>
            </div>
          </dl>
          <button type="button"
                  className="fgsc-btn"
                  data-test-id="forge-showcase-next-stage"
                  onClick={nextStage}>
            Advance to next stage
          </button>
        </aside>
      </div>
    </section>
  );
}

export default defineComponentSide<IForgeShowcaseSettings>({
  private: true,
  Component() {
    const styler = useStyler();
    const settings = useSettings<IForgeShowcaseSettings>();
    const addToHead = useAddToHead();
    const isPreview = useIsPreviewMode();
    const { theme, toggleTheme } = usePlatformTheme({
      defaultTheme: 'dark',
      scope: 'site',
      storageKey: 'mosetta.site.forge.theme',
      isolated: isPreview || undefined,
    });

    if (!isPreview) {
      addToHead('nc-theme-boot', 'script', {}, PlatformTheme.bootstrapScript({
        defaultTheme: 'dark',
        scope: 'site',
        storageKey: 'mosetta.site.forge.theme',
      }));
    }

    const cabinetOrigin = settings.cabinetOrigin || DEFAULT_SETTINGS.cabinetOrigin;
    const docsOrigin = settings.docsOrigin || DEFAULT_SETTINGS.docsOrigin;
    const projectOrigin = settings.projectOrigin || DEFAULT_SETTINGS.projectOrigin;
    const installHref = installHrefOf(cabinetOrigin, projectOrigin);

    return (
      <div {...styler.part('root')}
           className="dui-root fgsc-page"
           data-theme={theme}
           data-test-id="forge-showcase">
        <header className="fgsc-topbar">
          <div className="fgsc-topbar__inner">
            <a className="fgsc-brand"
               href="#top">
              <span className="fgsc-brand__mark"
                    aria-hidden="true">M</span>
              <span>Mosetta Forge</span>
              <span className="fgsc-brand__tag">@mosetta/forge</span>
            </a>
            <nav className="fgsc-nav"
                 aria-label="Forge showcase navigation">
              <a className="fgsc-nav__link"
                 href={cabinetOrigin}
                 rel="noreferrer">Cabinet</a>
              <a className="fgsc-nav__link"
                 href={docsOrigin}
                 rel="noreferrer">Docs</a>
              <ThemeToggle theme={theme}
                           onToggle={toggleTheme}
                           testId="forge-showcase-theme-toggle" />
            </nav>
          </div>
        </header>

        <main id="top"
              className="fgsc-main">
          <section className="fgsc-hero">
            <span className="fgsc-eyebrow">Official Mosetta Palette · In-Browser Code Sandbox</span>
            <h1 className="fgsc-title">Write, check, preview, and release custom tiles right inside Workbench.</h1>
            <p className="fgsc-lead">
              Edit TypeScript tiles with instant WebAssembly diagnostics, run isolated server draft builds, preview
              changes live, and publish immutable releases from /workbench/forge.
            </p>
            <div className="fgsc-actions">
              <a className="fgsc-btn fgsc-btn--primary"
                 data-test-id="palette-showcase-install"
                 href={installHref}>Connect to my site</a>
              <a className="fgsc-btn fgsc-btn--ghost"
                 href={docsOrigin}
                 rel="noreferrer">Read documentation</a>
            </div>
            <ul className="fgsc-pills"
                aria-label="Included Workbench routes and MCP tools">
              <li className="fgsc-pill">/workbench/forge</li>
              <li className="fgsc-pill">check_code</li>
              <li className="fgsc-pill">build_draft</li>
              <li className="fgsc-pill">release_code</li>
            </ul>
          </section>

          <ForgeWorkflowPreview />

          <section className="fgsc-grid"
                   aria-label="Key capabilities">
            {HIGHLIGHTS.map((item) => (
              <article key={item.title}
                       className="fgsc-card">
                <h2 className="fgsc-card__title">{item.title}</h2>
                <p className="fgsc-card__body">{item.body}</p>
              </article>
            ))}
          </section>

          <footer className="fgsc-footer">
            <span>@mosetta/forge · Published from its own independent project catalog</span>
            <a className="fgsc-nav__link"
               href={installHref}>Connect via Install Deep-link</a>
          </footer>
        </main>
      </div>
    );
  },
  defaultSettings() {
    return DEFAULT_SETTINGS;
  },
});
