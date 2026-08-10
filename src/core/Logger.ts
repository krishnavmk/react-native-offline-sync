export interface SyncLogger {
  debug(message: string, ...args: any[]): void;
  info(message: string, ...args: any[]): void;
  warn(message: string, ...args: any[]): void;
  error(message: string, ...args: any[]): void;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  silent: 4,
};

class DefaultLogger implements SyncLogger {
  private level: LogLevel = 'warn';

  setLevel(level: LogLevel) {
    this.level = level;
  }

  private shouldLog(level: LogLevel): boolean {
    return LOG_LEVEL_PRIORITY[level] >= LOG_LEVEL_PRIORITY[this.level];
  }

  debug(message: string, ...args: any[]) {
    if (this.shouldLog('debug')) console.debug(`[Sync] ${message}`, ...args);
  }

  info(message: string, ...args: any[]) {
    if (this.shouldLog('info')) console.info(`[Sync] ${message}`, ...args);
  }

  warn(message: string, ...args: any[]) {
    if (this.shouldLog('warn')) console.warn(`[Sync] ${message}`, ...args);
  }

  error(message: string, ...args: any[]) {
    if (this.shouldLog('error')) console.error(`[Sync] ${message}`, ...args);
  }
}

const defaultLogger = new DefaultLogger();

let currentLogger: SyncLogger = defaultLogger;

/**
 * Replace the default logger with a custom implementation.
 * Useful for integrating with Sentry, Crashlytics, or any custom logging backend.
 */
export function setLogger(logger: SyncLogger): void {
  currentLogger = logger;
}

/**
 * Set the log level for the default built-in logger.
 * Has no effect if a custom logger has been set via `setLogger()`.
 */
export function setLogLevel(level: LogLevel): void {
  defaultLogger.setLevel(level);
}

/**
 * Get the current active logger instance.
 */
export function getLogger(): SyncLogger {
  return currentLogger;
}
