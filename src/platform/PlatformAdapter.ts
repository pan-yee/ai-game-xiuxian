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

export type AdPlacementKey = 'mirror_wipe' | 'last_breath' | 'double_dao_fruit' | 'market_refresh';

export const AD_UNIT_MAP: Record<'DOUYIN' | 'XIAOHONGSHU' | 'WECHAT', Record<AdPlacementKey, string>> = {
  DOUYIN: {
    mirror_wipe: 'tt_adunit_mirror_wipe',
    last_breath: 'tt_adunit_last_breath',
    double_dao_fruit: 'tt_adunit_double_fruit',
    market_refresh: 'tt_adunit_market_refresh',
  },
  XIAOHONGSHU: {
    mirror_wipe: 'xhs_adunit_mirror_wipe',
    last_breath: 'xhs_adunit_last_breath',
    double_dao_fruit: 'xhs_adunit_double_fruit',
    market_refresh: 'xhs_adunit_market_refresh',
  },
  WECHAT: {
    mirror_wipe: 'adunit-wx-mirror-wipe',
    last_breath: 'adunit-wx-last-breath',
    double_dao_fruit: 'adunit-wx-double-fruit',
    market_refresh: 'adunit-wx-market-refresh',
  },
};

export function resolveAdUnitId(platform: 'DOUYIN' | 'XIAOHONGSHU' | 'WECHAT', placementId: string): string {
  const table = AD_UNIT_MAP[platform];
  return (table as Record<string, string>)[placementId] ?? placementId;
}

async function runMiniGameRewardedAd(
  sdk: any,
  platform: 'DOUYIN' | 'XIAOHONGSHU' | 'WECHAT',
  placementId: string,
  onMuteCb: (() => void) | null,
  onUnmuteCb: (() => void) | null
): Promise<boolean> {
  const adUnitId = resolveAdUnitId(platform, placementId);
  if (!adUnitId || typeof sdk?.createRewardedVideoAd !== 'function') return false;
  try {
    const ad = sdk.createRewardedVideoAd({ adUnitId });
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const onClose = (res: any) => {
        if (settled) return;
        settled = true;
        ad.offClose?.(onClose);
        ad.offError?.(onError);
        onUnmuteCb?.();
        resolve(Boolean(res && res.isEnded));
      };
      const onError = () => {
        if (settled) return;
        settled = true;
        ad.offClose?.(onClose);
        ad.offError?.(onError);
        onUnmuteCb?.();
        resolve(false);
      };
      ad.onClose(onClose);
      ad.onError?.(onError);
      onMuteCb?.();
      Promise.resolve(ad.show()).catch(() => onError());
    });
  } catch {
    onUnmuteCb?.();
    return false;
  }
}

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
      showRewardedBlessing(placementId: string) {
        return runMiniGameRewardedAd(tt, 'DOUYIN', placementId, onMuteCb, onUnmuteCb);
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
      showRewardedBlessing(placementId: string) {
        return runMiniGameRewardedAd(xhs, 'XIAOHONGSHU', placementId, onMuteCb, onUnmuteCb);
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
      showRewardedBlessing(placementId: string) {
        return runMiniGameRewardedAd(wx, 'WECHAT', placementId, onMuteCb, onUnmuteCb);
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
