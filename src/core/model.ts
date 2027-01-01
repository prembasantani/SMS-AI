/**
 * Tie-breaking message-type model: naive Bayes over binary token features, trained offline by
 * tools/train.py. Used only when the rules cannot place a message. It only ever picks a MessageType; it never
 * creates transactions, accounts or reminders.
 */
import type { MessageType } from './types';
import type { SenderInfo } from './senders';
import weights from './model-weights.json';

interface Weights {
  version: number;
  classes: string[];
  scale: number;
  prior: number[];
  features: Record<string, number[]>;
}

const W = weights as unknown as Weights;

export interface SenderFeatureInput {
  sender: SenderInfo;
  issuer: boolean;
  knownRole: string | null;
}

/** Features shared with the Python trainer (tools/featurize.ts writes them with this same function). */
export function featurize(body: string, s: SenderFeatureInput): string[] {
  const feats = new Set<string>();
  const { sender } = s;
  if (sender.isPhone) feats.add('s:phone');
  else if (sender.isShortCode) feats.add('s:short');
  else feats.add('s:alpha');
  if (sender.suffix) feats.add(`s:sfx_${sender.suffix}`);
  if (s.issuer) feats.add('s:issuer');
  if (s.knownRole) feats.add(`s:${s.knownRole}`);
  if (!s.issuer && !s.knownRole && !sender.isPhone) feats.add('s:unknown');

  const t = body
    .toLowerCase()
    .replace(/https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(?:com|in|co|ly|me|io|xyz|top|link|app|info|org|net)(?:\/\S*)?/g, ' zurl ')
    .replace(/(?:\brs\.?|\binr|₹)\s*\d[\d,]*(?:\.\d+)?/g, ' zamt ')
    .replace(/\b\d{0,6}[x*]{2,}\d{2,6}\b/g, ' zmask ')
    .replace(/\b[a-z0-9._-]+@[a-z]+\b/g, ' zvpa ')
    .replace(/\d+/g, (d) => (d.length <= 3 ? ' zdshort ' : d.length <= 6 ? ' zdcode ' : d.length <= 9 ? ' zdmid ' : d.length === 10 ? ' zdphone ' : ' zdlong '));
  const words = t.match(/[a-z]{2,}/g) ?? [];
  let prev = '';
  for (const w of words) {
    feats.add(w);
    if (prev) feats.add(`${prev}_${w}`);
    prev = w;
  }
  if (body.length < 40) feats.add('len:short');
  else if (body.length > 200) feats.add('len:long');
  return [...feats];
}

export interface Prediction {
  type: MessageType;
  confidence: number;
}

/** Evaluation hook: called each time analyze() consults the model. Not used by the app. */
export type ModelTracer = (p: Prediction | null, fallback: MessageType, used: MessageType) => void;
let tracer: ModelTracer | null = null;
export function setModelTracer(t: ModelTracer | null): void {
  tracer = t;
}
export function traceModel(p: Prediction | null, fallback: MessageType, used: MessageType): void {
  if (tracer) tracer(p, fallback, used);
}

export function modelReady(): boolean {
  return W.classes.length > 0;
}

export function predictType(feats: string[]): Prediction | null {
  if (!W.classes.length) return null;
  const scores = W.prior.slice();
  for (const f of feats) {
    const w = W.features[f];
    if (!w) continue;
    for (let i = 0; i < scores.length; i++) scores[i] += w[i] / W.scale;
  }
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  let z = 0;
  for (const sc of scores) z += Math.exp(sc - scores[best]);
  return { type: W.classes[best] as MessageType, confidence: 1 / z };
}
