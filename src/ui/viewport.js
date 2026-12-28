"use strict";

// Layout measurements use CSS pixels before pinch zoom. VisualViewport.height
// alone mixes keyboard occlusion with zoom and must not drive form resizing.
globalThis.EduViewport = Object.freeze({
  read(host = globalThis) {
    const viewport = host.visualViewport;
    const layoutHeight = Math.max(0, Number(host.innerHeight) || 0);
    const rawScale = Number(viewport?.scale);
    const scale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
    const visibleHeight = Number(viewport?.height) || layoutHeight;
    const height = Math.min(layoutHeight, visibleHeight * scale);
    const zoomed = Math.abs(scale - 1) > 0.01;
    return {
      height,
      scale,
      zoomed,
      // Native pinch panning owns its offset; custom scrolling must not fight it.
      top: zoomed ? 0 : Number(viewport?.offsetTop) || 0,
      keyboardReduced: !!viewport && layoutHeight - height > 120,
    };
  },
});
