import { Audio } from 'expo-av';
import AsyncStorage from '@react-native-async-storage/async-storage';

let successSound: Audio.Sound | null = null;
let errorSound: Audio.Sound | null = null;

export async function initSounds() {
  await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
}

export async function playSuccessBeep() {
  try {
    const soundEnabled = await AsyncStorage.getItem('@yunnuo_sound_enabled');
    if (soundEnabled === 'false') return;

    if (!successSound) {
      const { sound } = await Audio.Sound.createAsync(
        require('@/assets/sounds/beep_success.wav'),
        { shouldPlay: false }
      );
      successSound = sound;
    }
    await successSound.playFromPositionAsync(0);
  } catch {
    // fallback: use system beep pattern
  }
}

export async function playErrorAlarm() {
  try {
    const soundEnabled = await AsyncStorage.getItem('@yunnuo_sound_enabled');
    if (soundEnabled === 'false') return;

    if (!errorSound) {
      const { sound } = await Audio.Sound.createAsync(
        require('@/assets/sounds/beep_error.wav'),
        { shouldPlay: false }
      );
      errorSound = sound;
    }
    await errorSound.playFromPositionAsync(0);
  } catch {
    // fallback
  }
}
