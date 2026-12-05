import type { Tag } from '../engine/types';

export const TAG_COLOR: Record<Tag, string> = {
  fire: '#ff7a3c', shock: '#ffe14a', frost: '#7ad7ff', void: '#b06bff', dash: '#5cf2c0', crit: '#ff4f7a',
  kill: '#ff5252', proj: '#e8e8ff', shield: '#6aa8ff', summon: '#9be24a', blood: '#e0486a',
};
export const PLAYER_COLOR = '#4de8ff';
export const DANGER = '#ff2d45';
export const SHARD = '#7dffd6';
export const KIND_COLOR: Record<string, string> = { fire: '#ff9a4a', shock: '#ffe86a', frost: '#9fe4ff', void: '#c08bff', phys: '#ffffff', weapon: '#ffffff', enemy: '#ff2d45' };
export const REWARD_LABEL: Record<string, string> = { relic: 'RELIC', mod: 'WEAPON MOD', heal: 'REPAIR / SHOP', shards: 'SHARDS' };
export const REWARD_COLOR: Record<string, string> = { relic: '#ffd23c', mod: '#4de8ff', heal: '#5cff8a', shards: '#7dffd6' };
export const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
export const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
