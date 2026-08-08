type ReloadFn = () => Promise<void> | void;

class SyncInvalidationRegistry {
  private registry: Map<string, ReloadFn[]> = new Map();
  private timers: Record<string, any> = {};
  private isSuppressed = false;
  private pendingEntities = new Set<string>();

  setSuppressInvalidations(suppress: boolean) {
    this.isSuppressed = suppress;
    if (!suppress) {
      this.pendingEntities.forEach(entity => this.invalidateEntity(entity));
      this.pendingEntities.clear();
    }
  }

  registerInvalidator(entityName: string, fn: ReloadFn): () => void {
    if (!this.registry.has(entityName)) {
      this.registry.set(entityName, []);
    }
    this.registry.get(entityName)!.push(fn);

    return () => {
      const fns = this.registry.get(entityName);
      if (fns) {
        const idx = fns.indexOf(fn);
        if (idx !== -1) fns.splice(idx, 1);
      }
    };
  }

  invalidateEntity(entityName: string): void {
    if (this.isSuppressed) {
      this.pendingEntities.add(entityName);
      return;
    }

    const fns = this.registry.get(entityName);
    if (!fns || fns.length === 0) return;

    if (this.timers[entityName]) {
      clearTimeout(this.timers[entityName]);
    }

    this.timers[entityName] = setTimeout(() => {
      delete this.timers[entityName];

      fns.forEach(fn => {
        try {
          const result = fn();
          if (result instanceof Promise) {
            result.catch(err => console.warn(`[SyncRegistry] Reload failed for ${entityName}:`, err));
          }
        } catch (err) {
          console.warn(`[SyncRegistry] Reload threw for ${entityName}:`, err);
        }
      });
    }, 300);
  }
}

export const syncRegistry = new SyncInvalidationRegistry();
