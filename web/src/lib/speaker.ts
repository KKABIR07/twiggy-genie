/** Plays Genie's voice phrase by phrase, in order. One speaker for the whole page. */
let context: AudioContext | undefined;
let playing: AudioBufferSourceNode | undefined;
let turn = 0;
let queue: Promise<void> = Promise.resolve();
let waiting = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

const NOT: Record<string, string> = { can: "cannot", won: "will not", shan: "shall not", ain: "is not" };
/** "Can't" is easily heard as "can", which is dangerous in an allergy warning, so every "not" is said in full. */
export function fullWords(text: string): string {
  return text.replace(/\b([a-z]+n)['’ʼ]t\b/gi, (word, stem: string) => {
    const full = NOT[stem.toLowerCase()] ?? `${stem.slice(0, -1)} not`;
    if (word === word.toUpperCase()) return full.toUpperCase();
    return stem[0] === stem[0].toUpperCase() ? full[0].toUpperCase() + full.slice(1) : full;
  });
}

async function load(text: string): Promise<ArrayBuffer> {
  const res = await fetch("/api/speak", { method: "POST", body: JSON.stringify({ text }) });
  if (!res.ok) throw new Error(String(res.status));
  return res.arrayBuffer();
}

function browserVoice(text: string): Promise<void> {
  if (!("speechSynthesis" in window)) return Promise.resolve();
  return new Promise((resolve) => {
    const words = new SpeechSynthesisUtterance(text);
    words.lang = /[\u0980-\u09FF]/.test(text) ? "bn-IN" : /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
    words.onend = words.onerror = () => resolve();
    speechSynthesis.speak(words);
  });
}

export const speaker = {
  /** Browsers allow sound only after a click, so call this inside one. */
  unlock() {
    context ??= new AudioContext();
    void context.resume();
  },
  /** Starts fetching at once and plays after everything already queued. */
  say(words: string) {
    const text = fullWords(words);
    const mine = turn;
    const audio = load(text);
    audio.catch(() => {});
    waiting += 1;
    changed();
    queue = queue.then(async () => {
      try {
        if (mine !== turn) return;
        context ??= new AudioContext();
        const buffer = await context.decodeAudioData(await audio);
        if (mine !== turn) return;
        await new Promise<void>((resolve) => {
          playing = context!.createBufferSource();
          playing.buffer = buffer;
          playing.connect(context!.destination);
          playing.onended = () => resolve();
          playing.start();
        });
      } catch {
        if (mine === turn) await browserVoice(text);
      } finally {
        if (mine === turn) {
          waiting -= 1;
          changed();
        }
      }
    });
  },
  /** Resolves when everything queued so far has been said; false if it was interrupted. */
  async finished(): Promise<boolean> {
    const mine = turn;
    await queue;
    return mine === turn;
  },
  stop() {
    turn += 1;
    waiting = 0;
    playing?.stop();
    playing = undefined;
    queue = Promise.resolve();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    changed();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  isSpeaking: () => waiting > 0,
};
