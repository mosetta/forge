/**
 * @ui-surface forge.shell — Standalone root for the managed code workspace
 * @ui-case forge.shell.managed-page — The managed route places the sandbox inside a mountable root
 */
import { defineRootComponentSide } from '@mosetta/react';
import { defaultReactRoot } from '@mosetta/react/start';

export default defineRootComponentSide(defaultReactRoot);
