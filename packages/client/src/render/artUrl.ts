/**
 * The big arena and cut-in pictures (assets/art) are not part of the app's own download: a match brings what it needs and
 * the service worker keeps it (vite.config.ts). Their URLs carry the content's revision, so a kept copy is never asked for
 * again and a changed picture is a new URL.
 */
declare const __ART_REVS__: Record<string, string> | undefined;

const revs = typeof __ART_REVS__ === 'undefined' ? {} : __ART_REVS__;

export const art = (file: string) => `assets/art/${file}${revs[file] ? `?r=${revs[file]}` : ''}`;
