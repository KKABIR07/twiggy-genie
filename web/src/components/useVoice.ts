"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Language } from "@/lib/language";
import { speaker } from "@/lib/speaker";
import { SAMPLE_RATE, encodeWav } from "@/lib/wav";

const never = () => () => {};
const canRecord = () => !!navigator.mediaDevices?.getUserMedia && "MediaRecorder" in window;

const LOUD = 0.014; // average level that counts as speech
const QUIET_MS = 1300; // a pause this long ends the message
const NOTHING_MS = 7000;
const LONGEST_MS = 20_000;

async function toWav(recording: Blob): Promise<ArrayBuffer> {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await recording.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.ceil(audio.duration * SAMPLE_RATE), SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = audio;
    source.connect(offline.destination);
    source.start();
    return encodeWav((await offline.startRendering()).getChannelData(0));
  } finally {
    void context.close();
  }
}

type Heard = { text: string; language: Language };
async function understand(recording: Blob, before: Language): Promise<Heard> {
  const res = await fetch(`/api/voice?before=${before}`, { method: "POST", headers: { "content-type": "audio/wav" }, body: await toWav(recording) });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error?.message);
  return body;
}

type Session = { stop: () => void; cancel: () => void };
export type VoiceState = "idle" | "listening" | "understanding";

/** Records until the speaker pauses, then has our own voice engine write it down. */
export function useVoice(onHeard: (text: string, language: Language) => void) {
  const supported = useSyncExternalStore(never, canRecord, () => false);
  const [state, setState] = useState<VoiceState>("idle");
  const [problem, setProblem] = useState("");
  const session = useRef<Session | null>(null);
  const heard = useRef(onHeard);
  const before = useRef<Language>("en");
  useEffect(() => { heard.current = onHeard; }, [onHeard]);
  useEffect(() => () => { session.current?.cancel(); speaker.stop(); }, []);

  /** `quietly` is for continuing a spoken conversation: silence is then not a problem. */
  const toggle = useCallback(async (quietly = false) => {
    if (session.current) return session.current.stop();
    speaker.stop();
    setProblem("");
    let cancelled = false;
    session.current = { stop: () => { cancelled = true; }, cancel: () => { cancelled = true; } };
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      session.current = null;
      const missing = error instanceof DOMException && error.name === "NotFoundError";
      return setProblem(missing ? "No microphone found." : "Allow the microphone in your browser to talk to Genie.");
    }
    if (cancelled) {
      mic.getTracks().forEach((t) => t.stop());
      session.current = null;
      return;
    }

    const recorder = new MediaRecorder(mic);
    const chunks: Blob[] = [];
    const meter = new AudioContext();
    const analyser = meter.createAnalyser();
    meter.createMediaStreamSource(mic).connect(analyser);
    const levels = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let spoke = false;
    let lastLoud = started;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(levels);
      const level = Math.sqrt(levels.reduce((sum, x) => sum + x * x, 0) / levels.length);
      const now = performance.now();
      if (level > LOUD) {
        spoke = true;
        lastLoud = now;
      }
      if (now - started > LONGEST_MS || now - lastLoud > (spoke ? QUIET_MS : NOTHING_MS)) finish();
    }, 60);
    const finish = () => {
      clearInterval(timer);
      if (recorder.state !== "inactive") recorder.stop();
    };
    session.current = { stop: finish, cancel: () => { cancelled = true; finish(); } };

    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      mic.getTracks().forEach((t) => t.stop());
      void meter.close();
      session.current = null;
      if (cancelled) return;
      if (!spoke) {
        setState("idle");
        return quietly ? undefined : setProblem("Didn't hear anything. Tap the mic and try again.");
      }
      setState("understanding");
      try {
        const { text, language } = await understand(new Blob(chunks, { type: recorder.mimeType }), before.current);
        if (text) {
          before.current = language;
          heard.current(text, language);
        }
        else setProblem("Didn't catch that. Tap the mic and try again.");
      } catch (error) {
        setProblem((error instanceof Error && error.message) || "Couldn't understand that. Try again or type.");
      }
      setState("idle");
    };
    recorder.start();
    setState("listening");
  }, []);
  return { supported, state, problem, toggle };
}
