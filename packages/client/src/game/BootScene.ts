import Phaser from 'phaser';

/** The first scene: it only says the game can take a match (the match loads what it needs: GameScene.preload). */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  create() {
    this.game.events.emit('booted');
  }
}
