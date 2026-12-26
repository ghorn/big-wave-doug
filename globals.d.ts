// Browser integrations published by the classic audio script and opt-in logs.
interface Window {
  surfAudio: {
    enable(on: boolean): boolean;
    cue(name: string): void;
    update(frame: {
      t: number;
      paused: boolean;
      speed?: number;
      danger?: number;
      barrel?: number;
      carve?: number;
      underwater?: boolean;
    }): void;
  };
  dougWatch?: Record<string, number|boolean>;
  dougTrace?: ReturnType<typeof import('./trace.js').sample>[];
  dougFallTrace?: Record<string, unknown>[];
  webkitAudioContext?: typeof AudioContext;
}
interface WindowEventMap {
  'doug-feedback': CustomEvent<string>;
}

// Optional mobile capabilities. Browsers without them use the standard APIs.
interface Navigator {
  userAgentData?: { readonly mobile: boolean };
  readonly standalone?: boolean;
}
interface Document {
  readonly webkitFullscreenEnabled?: boolean;
  readonly webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?(): Promise<void> | void;
}
interface HTMLElement {
  webkitRequestFullscreen?(): Promise<void> | void;
}
