// Cloudflare Worker Entrypoint: P-LATE Nursing Study Suite — Encrypted Cloud Vault PWA
import { DurableObject } from 'cloudflare:workers';
import { SuiteVaultCore, handleWorkerFetch } from './worker-core.js';

export class SuiteVaultDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new SuiteVaultCore(ctx.storage);
    ctx.blockConcurrencyWhile(async () => {
      this.core.initSchema();
    });
  }

  getVaultConfig() {
    return this.core.getVaultConfig();
  }

  setVaultConfig(opts) {
    return this.core.setVaultConfig(opts);
  }

  checkAndRecordAuth(ip, isValid) {
    return this.core.checkAndRecordAuth(ip, isValid);
  }

  getBlob(blobKey) {
    return this.core.getBlob(blobKey);
  }

  listKbs() {
    return this.core.listKbs();
  }

  putBlob(blobKey, opts) {
    return this.core.putBlob(blobKey, opts);
  }

  deleteBlob(blobKey) {
    return this.core.deleteBlob(blobKey);
  }
}

export default {
  async fetch(request, env) {
    return handleWorkerFetch(request, env);
  },
};
