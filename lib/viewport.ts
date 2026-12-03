"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** A gap bigger than Safari's toolbar means the on-screen keyboard is up. */
const KEYBOARD_MIN = 120;

/**
 * Phones open the keyboard over the page: the page keeps its full height and only the
 * visible area (window.visualViewport) shrinks, and iOS may also pan the page up.
 * Returns the visible height, how far iOS panned, and whether the keyboard is up.
 */
export function keyboardState(innerHeight: number, vvHeight: number, vvOffsetTop: number) {
  return {
    height: Math.round(vvHeight),
    top: Math.max(0, Math.round(vvOffsetTop)),
    open: innerHeight - vvHeight > KEYBOARD_MIN,
  };
}

/** True when a scroll box is at (or within a thumb's reach of) its bottom. */
export function nearBottom(scrollTop: number, clientHeight: number, scrollHeight: number, slack = 80) {
  return scrollHeight - scrollTop - clientHeight <= slack;
}

/**
 * Keeps --vvh (visible height) and --vv-top (iOS pan) on <html>, and the kb-open class
 * while the keyboard is up, so chat screens and sheets sit exactly above the keyboard.
 */
export function ViewportWatcher() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const el = document.documentElement;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const s = keyboardState(window.innerHeight, vv.height, vv.offsetTop);
      el.style.setProperty("--vvh", `${s.height}px`);
      el.style.setProperty("--vv-top", `${s.top}px`);
      el.classList.toggle("kb-open", s.open);
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    apply();
    vv.addEventListener("resize", queue);
    vv.addEventListener("scroll", queue);
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", queue);
      vv.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      el.classList.remove("kb-open");
    };
  }, []);
  return null;
}

/**
 * A chat's message list: jump to the newest when the count changes, and stay pinned to the
 * bottom when the list gets shorter (keyboard opening, the text box growing) if you were
 * already at the bottom. Scrolls only the list, never the page, so nothing jumps.
 */
export function useStickToBottom(ref: RefObject<HTMLElement | null>, count: number) {
  const atBottom = useRef(true);
  useLayoutEffect(() => {
    const box = ref.current;
    if (box) box.scrollTop = box.scrollHeight;
    atBottom.current = true;
  }, [ref, count]);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const onScroll = () => {
      atBottom.current = nearBottom(box.scrollTop, box.clientHeight, box.scrollHeight);
    };
    const ro = new ResizeObserver(() => {
      if (atBottom.current) box.scrollTop = box.scrollHeight;
    });
    ro.observe(box);
    // Photos load after the first scroll and push things down.
    const onLoad = () => atBottom.current && (box.scrollTop = box.scrollHeight);
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("load", onLoad, true);
    return () => {
      ro.disconnect();
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("load", onLoad, true);
    };
  }, [ref]);
}
