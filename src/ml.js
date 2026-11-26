// Small, inspectable models: no remote training or opaque cloud dependencies.
export const tokenize = text => String(text).toLowerCase().match(/[a-z0-9_#.+-]{2,}/g) || [];
const examples = {
  system: ['show system status', 'why is my pc slow', 'what is using ram', 'check cpu memory usage', 'show running processes', 'computer performance', 'how much memory is available'],
  search: ['find files about foam', 'search my scripts', 'locate game design document', 'find the latest file', 'look for a project', 'search indexed documents'],
  remember: ['remember that I use Unity', 'save a memory about my project', 'remember my preference', 'save this note', 'store a note about development'],
  recall: ['what do you remember', 'recall my preferences', 'what was I working on', 'show my saved memories', 'what did I tell you'],
  git: ['check git status', 'show repository changes', 'what files changed in git', 'any uncommitted changes', 'git status please'],
  workflow: ['start my workflow', 'launch developer mode', 'prepare my workspace', 'run my unity workflow', 'open development workspace'],
  chat: ['hello there', 'hi jarvis', 'help me get started', 'what can you do', 'tell me about yourself', 'explain machine learning']
};
export class IntentModel {
  constructor(dataset = examples) {
    this.labels = Object.keys(dataset); this.vocab = new Set(); this.classes = {};
    const total = Object.values(dataset).flat().length;
    for (const [label, texts] of Object.entries(dataset)) {
      const counts = {}; let n = 0;
      for (const word of texts.flatMap(tokenize)) { this.vocab.add(word); counts[word] = (counts[word] || 0) + 1; n++; }
      this.classes[label] = { counts, n, prior: Math.log(texts.length / total) };
    }
  }
  predict(text) {
    const words = tokenize(text).filter(x => this.vocab.has(x));
    const scores = this.labels.map(label => {
      const c = this.classes[label];
      return { label, score: c.prior + words.reduce((s, w) => s + Math.log(((c.counts[w] || 0) + 1) / (c.n + this.vocab.size)), 0) };
    }).sort((a, b) => b.score - a.score);
    const denominator = scores.reduce((s, x) => s + Math.exp(x.score - scores[0].score), 0);
    return { intent: words.length ? scores[0].label : 'chat', confidence: words.length ? 1 / denominator : 0, knownTokens: words.length };
  }
  evaluate() {
    let correct = 0, total = 0; const confusion = {};
    for (const [label, texts] of Object.entries(examples)) {
      for (let i = 0; i < texts.length; i++) {
        const train = Object.fromEntries(Object.entries(examples).map(([k, v]) => [k, k === label ? v.filter((_, j) => j !== i) : v]));
        const result = new IntentModel(train).predict(texts[i]);
        correct += Number(result.intent === label); total++;
        const key = `${label} → ${result.intent}`; confusion[key] = (confusion[key] || 0) + 1;
      }
    }
    return { algorithm: 'Multinomial Naive Bayes', validation: 'Leave-one-out on bundled examples (not a production benchmark)', correct, total, accuracy: correct / total, confusion };
  }
}
export function rankDocuments(query, documents, limit = 8) {
  const terms = documents.map(d => tokenize(d.text));
  const df = new Map();
  for (const words of terms) for (const w of new Set(words)) df.set(w, (df.get(w) || 0) + 1);
  const vector = words => {
    const counts = new Map(); for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
    const v = new Map([...counts].map(([w, n]) => [w, (1 + Math.log(n)) * (Math.log((documents.length + 1) / ((df.get(w) || 0) + 1)) + 1)]));
    const norm = Math.hypot(...v.values()) || 1;
    return new Map([...v].map(([w, n]) => [w, n / norm]));
  };
  const q = vector(tokenize(query));
  return documents.map((d, i) => ({ ...d, score: [...vector(terms[i])].reduce((s, [w, n]) => s + n * (q.get(w) || 0), 0) }))
    .filter(d => d.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
export function detectAnomalies(sample, history) {
  if (history.length < 30) return { ready: false, samples: history.length, required: 30, alerts: [] };
  const median = xs => { const a = [...xs].sort((a, b) => a - b); return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; };
  const alerts = [];
  for (const key of ['cpu', 'memory']) {
    const values = history.map(x => x[key]); const center = median(values);
    const mad = median(values.map(x => Math.abs(x - center)));
    const score = (sample[key] - center) / Math.max(1.4826 * mad, 2);
    if (score > 3.5 && sample[key] > 65) alerts.push({ metric: key, value: sample[key], baseline: center, score, message: `${key.toUpperCase()} is unusually high compared with your recent baseline.` });
  }
  return { ready: true, samples: history.length, required: 30, alerts };
}
