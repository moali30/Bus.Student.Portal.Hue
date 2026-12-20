import type { HueBridge } from '../shared/api';

declare global {
  interface Window {
    hue: HueBridge;
  }
}

export {};
