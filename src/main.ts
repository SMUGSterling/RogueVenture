import { Game } from './game';
import { Fx } from './render/fx';
import { AudioEngine } from './audio/audio';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;

// localStorage can throw (private mode, blocked storage); fall back to memory.
const mem = new Map<string, string>();
const store = {
  getItem(k: string) { try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; } },
  setItem(k: string, v: string) { try { localStorage.setItem(k, v); } catch { mem.set(k, v); } },
};

const game = new Game(canvas, ui, store);
(window as unknown as { __game: Game }).__game = game;
game.attach(new Fx(), new AudioEngine());
game.start();
