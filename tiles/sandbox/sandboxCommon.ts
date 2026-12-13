import { ServerActionToken } from '@mosetta/server-action/core';

export interface ISourceTree {
  readonly snapshot: number | null;
  readonly files: Readonly<Record<string, string>>;
}

export interface ISourceEdit {
  readonly base: number | null;
  readonly write: Readonly<Record<string, string>>;
}

export interface IBuildInput {
  readonly snapshot?: number;
}

export interface IDraftInput extends IBuildInput {
  readonly note?: string;
  readonly channel?: string;
}

export interface IBuildReport {
  readonly ok: boolean;
  readonly snapshot?: number;
  readonly ms?: number;
  readonly output?: string;
  readonly stage?: string;
  readonly draft?: string;
  readonly look?: string;
  readonly refused?: string;
  readonly version?: string;
  readonly channel?: string;
  readonly revision?: number;
  readonly blocks?: unknown;
  readonly override?: string;
  readonly evicted?: readonly unknown[];
  readonly released?: readonly unknown[];
}

export const readSources = new ServerActionToken<Record<string, never>, ISourceTree>({ actionName: 'readSources' });
export const saveSources = new ServerActionToken<ISourceEdit, { snapshot: number }>({ actionName: 'saveSources' });
export const checkCode = new ServerActionToken<IBuildInput, IBuildReport>({ actionName: 'checkCode' });
export const buildDraft = new ServerActionToken<IDraftInput, IBuildReport>({ actionName: 'buildDraft' });
export const releaseCode = new ServerActionToken<IBuildInput, IBuildReport>({ actionName: 'releaseCode' });
