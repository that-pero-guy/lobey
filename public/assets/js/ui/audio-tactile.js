/**
 * Lobey OS — Audio / Tactile Interface
 * Muted: zero synthesized audio or audio-context cues.
 */

export function isSoundEnabled() {
    return false;
}

export function setSoundEnabled() {
    return false;
}

export function toggleSound() {
    return false;
}

export function playTactileCue() {
    // Disabled: no audio cues
}

export function bindTactileInteractions() {
    // Disabled: no audio interactions
}
