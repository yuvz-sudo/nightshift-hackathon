// Usage: load-check.ts <file>
// Loads one source file and says so when that fails. Such a file cannot be tested at all.
import { pathToFileURL } from 'node:url';

export const LOAD_FAILED = 'NIGHTSHIFT-LOAD-FAILED ';

if (import.meta.main) {
  // The file must not take its own path for an argument.
  const [path = ''] = process.argv.splice(2);
  try {
    await import(pathToFileURL(path).href);
  } catch (error) {
    console.log(`${LOAD_FAILED}${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
    process.exit(1);
  }
  process.exit(0);
}
