// Unified commercial platform bridge for Web / CrazyGames SDK v3 / TapTap / WeChat / Douyin / Xiaohongshu
export interface IPlatformBridge {
  readonly platformName: 'WECHAT' | 'DOUYIN' | 'XIAOHONGSHU' | 'CRAZYGAMES' | 'WEB_COMMERCIAL';
  showRewardedBlessing(placementId: string, label: string): Promise<boolean>;
  showMidgameAd?(): Promise<void>;
  notifyGameplayStart?(): void;
  notifyGameplayStop?(): void;
  notifyHappyTime?(): void;
  vibrateShort(style?: 'light' | 'medium' | 'heavy'): void;
  recordHighlightClip(action: 'START' | 'STOP_AND_SHARE', title?: string): void;
  saveMeta(key: string, data: unknown): void;
  loadMeta<T>(key: string): T | null;
  setAudioCallbacks?(onMute: () => void, onUnmute: () => void): void;
}

declare const wx: any;
declare const tt: any;
declare const xhs: any;

export function createPlatformBridge(): IPlatformBridge {
  let onMuteCb: (() => void) | null = null;
  let onUnmuteCb: (() => void) | null = null;

  const setAudioCallbacks = (onMute: () => void, onUnmute: () => void) => {
    onMuteCb = onMute;
    onUnmuteCb = onUnmute;
  };

  // 1. CrazyGames SDK v3 (auto-detected when running on crazygames.com or QA tool)
  const cgSdk = typeof window !== 'undefined' ? (window as any).CrazyGames?.SDK : null;
  if (cgSdk) {
    let lastMidgameMs = 0;
    try {
      cgSdk.init?.()?.then?.(() => {
        cgSdk.game?.loadingStop?.();
      });
    } catch {}
    return {
      platformName: 'CRAZYGAMES',
      setAudioCallbacks,
      notifyGameplayStart() {
        try { cgSdk.game?.gameplayStart?.(); } catch {}
      },
      notifyGameplayStop() {
        try { cgSdk.game?.gameplayStop?.(); } catch {}
      },
      notifyHappyTime() {
        try { cgSdk.game?.happytime?.(); } catch {}
      },
      async showRewardedBlessing(_placementId: string, _label: string) {
        return new Promise<boolean>((resolve) => {
          try {
            cgSdk.ad.requestAd('rewarded', {
              adStarted: () => onMuteCb?.(),
              adFinished: () => {
                onUnmuteCb?.();
                resolve(true);
              },
              adError: () => {
                onUnmuteCb?.();
                resolve(true); // Graceful fallback when no ad fill in QA
              },
            });
          } catch {
            resolve(true);
          }
        });
      },
      async showMidgameAd() {
        const now = Date.now();
        if (now - lastMidgameMs < 90_000) return; // 90s cooldown per CrazyGames QA rules
        lastMidgameMs = now;
        await new Promise<void>((resolve) => {
          try {
            cgSdk.ad.requestAd('midgame', {
              adStarted: () => onMuteCb?.(),
              adFinished: () => { onUnmuteCb?.(); resolve(); },
              adError: () => { onUnmuteCb?.(); resolve(); },
            });
          } catch {
            resolve();
          }
        });
      },
      vibrateShort(style = 'medium') {
        try { navigator.vibrate?.(style === 'heavy' ? 40 : 20); } catch {}
      },
      recordHighlightClip() {},
      saveMeta(key, data) {
        try {
          const json = JSON.stringify(data);
          cgSdk.data?.setItem?.(key, json);
          localStorage.setItem(key, json);
        } catch {}
      },
      loadMeta<T>(key: string): T | null {
        try {
          const raw = cgSdk.data?.getItem?.(key) ?? localStorage.getItem(key);
          return raw ? (JSON.parse(raw) as T) : null;
        } catch {
          return null;
        }
      },
    };
  }

  // 2. Douyin MiniGame
  if (typeof tt !== 'undefined' && tt.createRewardedVideoAd) {
    return {
      platformName: 'DOUYIN',
      setAudioCallbacks,
      async showRewardedBlessing(adUnitId: string) {
        try {
          const ad = tt.createRewardedVideoAd({ adUnitId });
          onMuteCb?.();
          await ad.show();
          return await new Promise<boolean>((resolve) => {
            const onClose = (res: any) => {
              ad.offClose?.(onClose);
              onUnmuteCb?.();
              resolve(Boolean(res && res.isEnded));
            };
            ad.onClose(onClose);
          });
        } catch {
          onUnmuteCb?.();
          return true;
        }
      },
      vibrateShort() {
        tt.vibrateShort?.();
      },
      recordHighlightClip(action: 'START' | 'STOP_AND_SHARE', title?: string) {
        const rec = tt.getGameRecorderManager?.();
        if (!rec) return;
        if (action === 'START') rec.start({ duration: 30 });
        else {
          rec.stop();
          if (title && tt.shareAppMessage) {
            tt.shareAppMessage({ channel: 'video', title });
          }
        }
      },
      saveMeta(key, data) {
        try { tt.setStorageSync?.(key, JSON.stringify(data)); } catch {}
      },
      loadMeta<T>(key: string): T | null {
        try {
          const raw = tt.getStorageSync?.(key);
          return raw ? (JSON.parse(raw) as T) : null;
        } catch { return null; }
      },
    };
  }

  // 3. Xiaohongshu MiniGame
  if (typeof xhs !== 'undefined' && xhs.createRewardedVideoAd) {
    return {
      platformName: 'XIAOHONGSHU',
      setAudioCallbacks,
      async showRewardedBlessing(adUnitId: string) {
        try {
          const ad = xhs.createRewardedVideoAd({ adUnitId });
          onMuteCb?.();
          await ad.show();
          return await new Promise<boolean>((resolve) => {
            const onClose = (res: any) => {
              ad.offClose?.(onClose);
              onUnmuteCb?.();
              resolve(Boolean(res && res.isEnded));
            };
            ad.onClose(onClose);
          });
        } catch {
          onUnmuteCb?.();
          return true;
        }
      },
      vibrateShort() {
        xhs.vibrateShort?.();
      },
      recordHighlightClip() {},
      saveMeta(key, data) {
        try { xhs.setStorageSync?.(key, JSON.stringify(data)); } catch {}
      },
      loadMeta<T>(key: string): T | null {
        try {
          const raw = xhs.getStorageSync?.(key);
          return raw ? (JSON.parse(raw) as T) : null;
        } catch { return null; }
      },
    };
  }

  // 4. WeChat MiniGame
  if (typeof wx !== 'undefined' && wx.createRewardedVideoAd) {
    return {
      platformName: 'WECHAT',
      setAudioCallbacks,
      async showRewardedBlessing(adUnitId: string) {
        try {
          const ad = wx.createRewardedVideoAd({ adUnitId });
          onMuteCb?.();
          await ad.show();
          return await new Promise<boolean>((resolve) => {
            const onClose = (res: any) => {
              ad.offClose?.(onClose);
              onUnmuteCb?.();
              resolve(Boolean(res && res.isEnded));
            };
            ad.onClose(onClose);
          });
        } catch {
          onUnmuteCb?.();
          return true;
        }
      },
      vibrateShort(style = 'medium') {
        wx.vibrateShort?.({ type: style });
      },
      recordHighlightClip() {},
      saveMeta(key, data) {
        try { wx.setStorageSync?.(key, JSON.stringify(data)); } catch {}
      },
      loadMeta<T>(key: string): T | null {
        try {
          const raw = wx.getStorageSync?.(key);
          return raw ? (JSON.parse(raw) as T) : null;
        } catch { return null; }
      },
    };
  }

  // 5. Web / GitHub Pages / Netlify / Cloudflare Pages / itch.io / Game Jolt / TapTap / Steam
  return {
    platformName: 'WEB_COMMERCIAL',
    setAudioCallbacks,
    notifyGameplayStart() {},
    notifyGameplayStop() {},
    notifyHappyTime() {},
    async showRewardedBlessing(_placementId: string, _label: string) {
      return true;
    },
    vibrateShort(style = 'medium') {
      const ms = style === 'heavy' ? 45 : style === 'light' ? 14 : 25;
      try { navigator.vibrate?.(ms); } catch {}
    },
    recordHighlightClip() {},
    saveMeta(key, data) {
      try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
    },
    loadMeta<T>(key: string): T | null {
      try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch { return null; }
    },
  };
}
