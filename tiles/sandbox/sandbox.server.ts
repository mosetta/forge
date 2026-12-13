import { AppError } from '@mosetta/core';
import { defineServerSide, DiInject, DiServerAction, ServerAction, SITE_TOKEN } from '@mosetta/server-action/server';
import type { ICreateSchema, IServerActionAccess, IServerActionPayload, ISiteOfCall } from '@mosetta/server-action/server';
import { buildDraft, checkCode, readSources, releaseCode, saveSources } from './sandboxCommon';
import type { IBuildInput, IBuildReport, IDraftInput, ISourceEdit, ISourceTree } from './sandboxCommon';

type TOperation = 'sources' | 'check' | 'draft' | 'release';
type TCodePermission = 'code.edit' | 'code.release';

class ForgeError extends AppError {
  constructor(message: string) {
    super({ appErrorType: 'FORGE_ERROR', message });
  }
}

// Only project-wide grants apply. The platform also checks the delegated caller on every operation.
function mayBuild({ request, caller }: IServerActionAccess<unknown>, permission: TCodePermission): boolean {
  if (!Array.isArray(caller?.may)) return false;
  try {
    const target = JSON.parse(request.headers.get('x-mosetta-project-access') ?? 'null') as { projectId?: unknown } | null;
    return typeof target?.projectId === 'string' && target.projectId.length > 0
      && caller.may.some((grant) => grant?.projectId === target.projectId && grant.scopeId === '*'
        && (grant.permission === permission || grant.permission === '*'));
  } catch {
    // Missing or malformed trusted project context cannot authorize a build.
    return false;
  }
}

interface IApiResult extends IBuildReport {
  readonly error?: { readonly message?: string };
  readonly release?: { readonly fresh?: readonly unknown[] };
}

/** The site chooses both destination and palette. Inputs cannot name a different build target. */
class ProjectCode {
  constructor(private readonly site: ISiteOfCall) {}

  async send<T>(operation: TOperation, input?: unknown): Promise<T> {
    const { code } = this.site;
    if (!code) throw new ForgeError('Code builds are unavailable for this project.');
    const response = await code.fetch(`/v1/palettes/${code.palette}/${operation}`, {
      headers: { accept: 'application/json', ...(input ? { 'content-type': 'application/json' } : {}) },
      ...(input ? { method: 'POST', body: JSON.stringify(input) } : {}),
    });
    const body = await response.json().catch(() => null) as IApiResult | null;
    if (!body || (!response.ok && !(response.status === 422 && body.ok === false && body.stage))) {
      throw new ForgeError(body?.error?.message ?? `The build service returned HTTP ${response.status}.`);
    }
    return body as T;
  }

  async draft(input: IDraftInput): Promise<IBuildReport> {
    const body = await this.send<Omit<IApiResult, 'draft'> & {
      draft?: { id: string; version?: string; revision?: number; channel?: string; blocks?: unknown };
    }>('draft', input);
    if (!body.draft?.id) return { ...body, ok: false, draft: undefined };
    const { id, channel, revision, blocks, version } = body.draft;
    return {
      ok: true, draft: id, channel, revision, blocks, version: version ?? body.version,
      snapshot: body.snapshot, override: `${this.site.code!.palette}:${id}`, look: body.look, evicted: body.evicted,
    };
  }

  async release(input: IBuildInput): Promise<IBuildReport> {
    const { release, ...body } = await this.send<IApiResult>('release', input);
    return { ...body, released: release?.fresh ?? [] };
  }
}

const capabilities = ['host.outbound'] as const;

/** @action-case forge.sandbox.read-sources [auth,validation,happy,error] — Open the project's source snapshot */
@DiServerAction(readSources, { description: 'Open the project palette sources.', capabilities })
class ReadSources extends ServerAction<Record<string, never>, ISourceTree> {
  constructor(@DiInject(SITE_TOKEN) private readonly site: ISiteOfCall) { super(); }
  authorize(access: IServerActionAccess<unknown>) { return mayBuild(access, 'code.edit'); }
  createSchema({ builder }: ICreateSchema) { return builder.object({}).strict(); }
  action() { return new ProjectCode(this.site).send<ISourceTree>('sources'); }
}

/** @action-case forge.sandbox.save-sources [auth,validation,happy,error] — Save over the loaded snapshot */
@DiServerAction(saveSources, { description: 'Save source edits as a new snapshot.', capabilities })
class SaveSources extends ServerAction<ISourceEdit, { snapshot: number }> {
  constructor(@DiInject(SITE_TOKEN) private readonly site: ISiteOfCall) { super(); }
  authorize(access: IServerActionAccess<unknown>) { return mayBuild(access, 'code.edit'); }
  createSchema({ builder }: ICreateSchema) {
    return builder.object({
      base: builder.number().int().positive().nullable(),
      write: builder.record(builder.string().min(1).max(256), builder.string().max(262144)),
    }).strict();
  }
  action({ input }: IServerActionPayload<ISourceEdit>) {
    return new ProjectCode(this.site).send<{ snapshot: number }>('sources', input);
  }
}

/** @action-case forge.sandbox.check-code [auth,validation,happy,error] — Check the saved snapshot in the project builder */
@DiServerAction(checkCode, {
  capabilities,
  mcp: { name: 'check_code', description: 'Typecheck and build the saved project palette without publishing. Returns compiler diagnostics and timings.', readOnly: true },
})
class CheckCode extends ServerAction<IBuildInput, IBuildReport> {
  constructor(@DiInject(SITE_TOKEN) private readonly site: ISiteOfCall) { super(); }
  authorize(access: IServerActionAccess<unknown>) { return mayBuild(access, 'code.edit'); }
  createSchema({ builder }: ICreateSchema) {
    return builder.object({ snapshot: builder.number().int().positive().optional() }).strict();
  }
  action({ input }: IServerActionPayload<IBuildInput>) {
    return new ProjectCode(this.site).send<IBuildReport>('check', input);
  }
}

/** @action-case forge.sandbox.build-draft [auth,validation,happy,error] — Build a preview without releasing a version */
@DiServerAction(buildDraft, {
  capabilities,
  mcp: { name: 'build_draft', description: 'Build a preview of the saved project palette after check_code. Returns the draft ID, override and preview link.', readOnly: false },
})
class BuildDraft extends ServerAction<IDraftInput, IBuildReport> {
  constructor(@DiInject(SITE_TOKEN) private readonly site: ISiteOfCall) { super(); }
  authorize(access: IServerActionAccess<unknown>) { return mayBuild(access, 'code.edit'); }
  createSchema({ builder }: ICreateSchema) {
    return builder.object({
      snapshot: builder.number().int().positive().optional(),
      note: builder.string().trim().max(140).optional(),
      channel: builder.string().trim().max(48).optional(),
    }).strict();
  }
  action({ input }: IServerActionPayload<IDraftInput>) { return new ProjectCode(this.site).draft(input); }
}

/** @action-case forge.sandbox.release-code [auth,validation,happy,error] — Release the next version with a separate release permission */
@DiServerAction(releaseCode, {
  capabilities,
  mcp: { name: 'release_code', description: 'Build and publish a new project palette version. Use only after approval and a successful check_code on the same snapshot.', readOnly: false },
})
class ReleaseCode extends ServerAction<IBuildInput, IBuildReport> {
  constructor(@DiInject(SITE_TOKEN) private readonly site: ISiteOfCall) { super(); }
  authorize(access: IServerActionAccess<unknown>) { return mayBuild(access, 'code.release'); }
  createSchema({ builder }: ICreateSchema) {
    return builder.object({ snapshot: builder.number().int().positive().optional() }).strict();
  }
  action({ input }: IServerActionPayload<IBuildInput>) { return new ProjectCode(this.site).release(input); }
}

export default defineServerSide({ services: [ReadSources, SaveSources, CheckCode, BuildDraft, ReleaseCode] });
