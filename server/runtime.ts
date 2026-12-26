import { tractorCards } from './knowledge/card-archive';
import { getLiterature } from './knowledge/literature';
import { getMemoryStore } from './memory/store';
import fs from 'node:fs';
import path from 'node:path';
import { initializeEnvironment } from './config/environment';
import { createDiagnosticService, type DiagnosticService } from './diagnosis/service';
import { getGraphVersion, getKnowledgeCatalog } from './knowledge/catalog';
import { loadKnowledgeBase, stats } from './knowledge/retriever';
import { getLlmRouter, type LlmStatus } from './llm/router';
import { telemetryFromEnvironment, type TelemetryRuntime } from './telemetry/runtime';

export interface ServerRuntime {
  rootDirectory: string;
  version: string;
  diagnose: DiagnosticService;
  getKnowledgeStats: typeof stats;
  getLlmStatus: () => LlmStatus;
  getGraphVersion?: typeof getGraphVersion;
  getCatalog: typeof getKnowledgeCatalog;
  getMemoryStore?: typeof getMemoryStore;
  telemetry?: TelemetryRuntime;
}

/** Explicit startup composition; importing the app factory performs no initialization. */
export function createServerRuntime(): ServerRuntime {
  initializeEnvironment();
  // The snapshot checks the full hierarchy, common definitions and sources
  // before serving chat or health. Reuse its lazy selector on the first
  // catalog request so a chat-only server never builds the navigation tree.
  loadKnowledgeBase();
  const llm = getLlmRouter();
  const rootDirectory = process.cwd();
  const version: string = JSON.parse(fs.readFileSync(path.resolve(rootDirectory, 'package.json'), 'utf8')).version;
  return {
    rootDirectory, version, getMemoryStore,
    telemetry: telemetryFromEnvironment(rootDirectory),
    diagnose: createDiagnosticService(llm, { literatureSearch: getLiterature, cardArchive: tractorCards }),
    getKnowledgeStats: stats,
    getLlmStatus: () => llm.getStatus(),
    getGraphVersion,
    getCatalog: getKnowledgeCatalog,
  };
}
