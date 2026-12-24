/**
 * The painted art of the arenas (assets/art, made by tools/arena/install.py): each theme's back wall, seamless floor, ledge
 * strip and, for the hall, its pillar. About 1 MB a theme, so a match loads its own arena's files only, and the screens
 * before it fetch them ahead (prefetchArena). When a file fails to download, the arena is drawn in the hall's art.
 */
import type Phaser from 'phaser';
import { art } from './artUrl';

const PLAIN = 'arena-plain';

/** The theme's files, as [texture key, url]. */
export function arenaFiles(theme: string): [string, string][] {
  const files = [`wall-${theme}.jpg`, `floor-${theme}.jpg`, `p-${theme}.png`];
  if (theme === 'hall') files.push('pillar-hall.png');
  return files.map((f) => [f.slice(0, -4), art(f)]);
}

/** Loads what the arena still lacks (in a scene's preload); a file that will not come brings the hall's in its place. */
export function queueArena(scene: Phaser.Scene, theme: string) {
  const queue = (t: string) => {
    for (const [key, url] of arenaFiles(t)) if (!scene.textures.exists(key)) scene.load.image(key, url);
  };
  queue(theme);
  if (theme === 'hall') return;
  const failed = (file: Phaser.Loader.File) => {
    if (!arenaFiles(theme).some(([key]) => key === file.key)) return;
    scene.load.off('loaderror', failed);
    queue('hall');
  };
  scene.load.on('loaderror', failed);
  scene.load.once('complete', () => scene.load.off('loaderror', failed));
}

const fetched = new Set<string>();

/** Brings an arena's files onto the device ahead of its match. */
export function prefetchArena(theme: string) {
  if (fetched.has(theme)) return;
  fetched.add(theme);
  for (const [, url] of arenaFiles(theme)) {
    const img = new Image();
    // (a file that fails is loaded, or replaced, by the match)
    img.onerror = () => fetched.delete(theme);
    img.src = url;
  }
}

/** Drops the art of every arena but this one (between matches: about 20 MB of textures each). */
export function releaseArenas(textures: Phaser.Textures.TextureManager, keep: string) {
  for (const key of textures.getTextureKeys()) if (/^(wall|floor|p|pillar)-/.test(key) && !key.endsWith(`-${keep}`)) textures.remove(key);
}

/** The texture to draw a part of the arena with: the theme's own, the hall's, or plain dark stone. */
export function arenaTexture(textures: Phaser.Textures.TextureManager, part: 'wall' | 'floor' | 'p', theme: string): string {
  for (const key of [`${part}-${theme}`, `${part}-hall`]) if (textures.exists(key)) return key;
  if (!textures.exists(PLAIN)) {
    const tex = textures.createCanvas(PLAIN, 96, 64)!;
    tex.context.fillStyle = '#3a3340';
    tex.context.fillRect(0, 0, 96, 64);
    tex.refresh();
  }
  return PLAIN;
}
