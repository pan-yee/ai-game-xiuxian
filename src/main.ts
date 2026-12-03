import './styles.css';
import { createPlatformBridge } from './platform/PlatformAdapter';
import { AudioEngine } from './audio/AudioEngine';
import { GameState } from './core/GameState';
import { AppController } from './ui/AppController';

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app root container missing');
}

const platform = createPlatformBridge();
const audio = new AudioEngine();
platform.setAudioCallbacks?.(
  () => audio.setAdMuted(true),
  () => audio.setAdMuted(false)
);
const state = new GameState(platform);
new AppController(root, state, audio, platform);
