/** The app's name and file extension. Change them in brand.json; the desktop program reads the same file.
 *  Up to version 0.8 the app was called Tenon. Files from then say so inside and still open, and the browser keeps projects under that name so nobody loses sight of theirs. */
import brand from '../../brand.json';
import { version } from '../../package.json';
/** The version being run, as package.json has it. */
export const VERSION: string = version;
export const NAME: string = brand.name, EXT: string = brand.ext, /** for file pickers */ EXTS = [brand.ext, ...brand.oldExts].map(e => '.' + e).join();
export type Format = 'scoundrel' | 'tenon';
export const FORMAT: Format = 'scoundrel', isFormat = (f: unknown): f is Format => f === FORMAT || f === 'tenon', isBackup = (f: unknown) => f === FORMAT + '-backup' || f === 'tenon-backup';
/** Where the browser keeps projects and settings. It must never change. */
export const KEEP = 'tenon';
