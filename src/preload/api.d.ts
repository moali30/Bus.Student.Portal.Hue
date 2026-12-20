import type { Bridge } from '../shared/api';

declare global {
  interface Window {
    marsad: Bridge;
  }
}

export {};
