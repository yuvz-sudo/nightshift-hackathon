// Finds the programs the crew starts itself, so that each is run by its full path.
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

const anyoneCanWrite = (path: string) => (statSync(path).mode & constants.S_IWOTH) !== 0;

/**
 * The full path of the first program with this name in `searchPath`. Relative entries are ignored, because
 * they depend on the current folder. A place where any user could have put the program is refused.
 */
export function findProgram(name: string, searchPath: string = process.env.PATH ?? ''): string {
  const path = searchPath.split(delimiter).filter(isAbsolute).map((folder) => join(folder, name)).find(isProgram);
  if (path === undefined) throw new Error(`The program ${name} was not found in any folder of PATH.`);
  const real = realpathSync(path);
  const open = [dirname(path), dirname(real), real].find(anyoneCanWrite);
  if (open !== undefined) throw new Error(`The program ${name} is not used, because every user can change ${open}.`);
  return path;
}

const found = new Map<string, string>();

/** Looks in PATH once per program, so that a later change cannot swap it during a run. */
export function programPath(name: string): string {
  const path = found.get(name) ?? findProgram(name);
  found.set(name, path);
  return path;
}
